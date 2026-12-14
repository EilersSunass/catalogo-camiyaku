// Corrige el tema y quita etiquetas de productos existentes desde un JSON
// [{ id, name, topic?, quitarTags?: string[] }].
// Uso:
//   npx tsx --env-file=.env scripts/corregir-metadatos.ts <archivo.json>           (simulación, no escribe)
//   npx tsx --env-file=.env scripts/corregir-metadatos.ts <archivo.json> --apply   (aplica)
// Las etiquetas solo se desvinculan del producto; la etiqueta sigue existiendo. Registra auditoría.
import { PrismaClient } from '@prisma/client'
import { readFileSync } from 'fs'

type Correccion = { id: string; name: string; topic?: string; quitarTags?: string[] }

const ACTOR = 'Gerald' // usuario ADMIN que figura en la auditoría

const prisma = new PrismaClient()

async function main() {
  const [archivo, flag] = process.argv.slice(2)
  if (!archivo) throw new Error('Falta el archivo JSON')
  const aplicar = flag === '--apply'
  const correcciones: Correccion[] = JSON.parse(readFileSync(archivo, 'utf8'))

  const actor = await prisma.user.findFirst({ where: { name: ACTOR, role: 'ADMIN' } })
  if (!actor) throw new Error(`No existe el ADMIN ${ACTOR}`)

  console.log(aplicar ? '== MODO APLICAR ==' : '== SIMULACIÓN (sin cambios) ==')
  let cambiados = 0
  for (const c of correcciones) {
    const actual = await prisma.product.findUnique({
      where: { id: c.id },
      include: { tags: { include: { tag: true } } },
    })
    if (!actual) {
      console.log(`OMITIDO (no existe el id): ${c.name}`)
      continue
    }
    const tagsActuales = actual.tags.map(t => t.tag.name)
    const cambiaTema = c.topic !== undefined && c.topic !== (actual.topic ?? '')
    const quitar = actual.tags.filter(t => (c.quitarTags || []).includes(t.tag.name))
    const noEstan = (c.quitarTags || []).filter(n => !tagsActuales.includes(n))

    if (!cambiaTema && quitar.length === 0) {
      console.log(`SIN CAMBIOS: ${actual.name}`)
      continue
    }
    console.log(`CAMBIAR: ${actual.name}`)
    if (cambiaTema) console.log(`  tema: "${actual.topic ?? ''}" -> "${c.topic}"`)
    if (quitar.length) {
      const quedan = tagsActuales.filter(n => !quitar.some(q => q.tag.name === n))
      console.log(`  etiquetas: [${tagsActuales.join(', ')}] -> [${quedan.join(', ')}]`)
    }
    if (noEstan.length) console.log(`  aviso: no tiene las etiquetas ${noEstan.join(', ')}`)
    if (!aplicar) continue

    await prisma.$transaction([
      ...(cambiaTema ? [prisma.product.update({ where: { id: c.id }, data: { topic: c.topic } })] : []),
      ...quitar.map(t => prisma.productTag.delete({ where: { productId_tagId: { productId: c.id, tagId: t.tagId } } })),
      prisma.auditLog.create({
        data: {
          entity: 'Product', entityId: c.id, action: 'UPDATE',
          userId: actor.id, productId: c.id,
          diff: JSON.stringify({
            ...(cambiaTema ? { topic: { antes: actual.topic ?? null, despues: c.topic } } : {}),
            ...(quitar.length ? { tagsQuitados: quitar.map(t => t.tag.name) } : {}),
            origen: 'corregir-metadatos',
          }),
        },
      }),
    ])
    cambiados++
  }
  console.log(aplicar ? `Productos cambiados: ${cambiados}` : 'Simulación terminada. Usa --apply para aplicar.')
}

main().catch(e => { console.error(e.message); process.exit(1) }).finally(() => prisma.$disconnect())
