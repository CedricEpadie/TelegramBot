const stub = (f) => new URL(`./stubs/${f}`, import.meta.url).href
const MAP = { grammy: stub('grammy.mjs') }
export async function resolve(specifier, context, next) {
  if (MAP[specifier]) return { url: MAP[specifier], shortCircuit: true }
  const r = await next(specifier, context)
  if (/\/src\/telegram\/transport\.js$/.test(r.url)) return { url: stub('transport.mjs'), shortCircuit: true }
  return r
}
