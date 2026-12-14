// Completa la descripción de productos existentes desde un JSON [{ id, name, description, confianza }].
// Uso:
//   npx tsx --env-file=.env scripts/actualizar-descripciones.ts <archivo.json>           (simulación, no escribe)
//   npx tsx --env-file=.env scripts/actualizar-descripciones.ts <archivo.json> --apply   (actualiza)
// Solo toca productos que hoy no tienen descripción y cuya propuesta tiene confianza "alta".
// Registra cada cambio en la auditoría.
import { PrismaClient } from '@prisma/client'
import { readFileSync } from 'fs'

type Propuesta = { id: string; name: string; description: string; confianza?: string }

const ACTOR = 'Gerald' // usuario ADMIN que figura en la auditoría

const prisma = new PrismaClient()

async function main() {
  const [archivo, flag] = process.argv.slice(2)
  if (!archivo) throw new Error('Falta el archivo JSON')
  const aplicar = flag === '--apply'
  const propuestas: Propuesta[] = JSON.parse(readFileSync(archivo, 'utf8'))

  const actor = await prisma.user.findFirst({ where: { name: ACTOR, role: 'ADMIN' } })
  if (!actor) throw new Error(`No existe el ADMIN ${ACTOR}`)

  console.log(aplicar ? '== MODO APLICAR ==' : '== SIMULACIÓN (sin cambios) ==')
  let actualizados = 0
  for (const p of propuestas) {
    if (p.confianza !== 'alta') {
      console.log(`OMITIDO (confianza ${p.confianza ?? '?'}): ${p.name}`)
      continue
    }
    const actual = await prisma.product.findUnique({ where: { id: p.id }, select: { name: true, description: true } })
    if (!actual) {
      console.log(`OMITIDO (no existe el id): ${p.name}`)
      continue
    }
    if (actual.description && actual.description.trim()) {
      console.log(`OMITIDO (ya tiene descripción): ${actual.name}`)
      continue
    }
    const descripcion = p.description.trim()
    console.log(`ACTUALIZAR: ${actual.name} (${descripcion.length} car.)`)
    if (!aplicar) continue

    await prisma.product.update({ where: { id: p.id }, data: { description: descripcion } })
    await prisma.auditLog.create({
      data: {
        entity: 'Product', entityId: p.id, action: 'UPDATE',
        userId: actor.id, productId: p.id,
        diff: JSON.stringify({ description: { antes: actual.description ?? null, despues: descripcion }, origen: 'actualizar-descripciones' }),
      },
    })
    actualizados++
  }
  console.log(aplicar ? `Actualizados: ${actualizados}` : 'Simulación terminada. Usa --apply para actualizar.')
}

main().catch(e => { console.error(e.message); process.exit(1) }).finally(() => prisma.$disconnect())
