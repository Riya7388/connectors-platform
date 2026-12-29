// A tiny in-memory stand-in for supabase-js, with only what the functions use.
export const tables: Record<string, any[]> = {}
export const users: Record<string, any> = {}

const get = (row: any, path: string) => path.split(".").reduce((v, k) => v?.[k], row)

function query(rows: any[]) {
  let result = rows
  const q: any = {
    select: () => q, order: () => q, limit: () => q, overlaps: () => q,
    eq: (k: string, v: any) => { result = result.filter((r) => get(r, k) === v); return q },
    in: (k: string, v: any[]) => { result = result.filter((r) => v.includes(get(r, k))); return q },
    single: () => Promise.resolve(result[0] ? { data: result[0], error: null } : { data: null, error: {} }),
    maybeSingle: () => Promise.resolve({ data: result[0] ?? null, error: null }),
    then: (ok: any) => Promise.resolve({ data: result, count: result.length, error: null }).then(ok),
  }
  return q
}

export const createClient = () => ({
  from: (name: string) => ({
    ...query(tables[name] ?? []),
    insert: (row: any) => {
      const rows = tables[name] ??= []
      if (rows.some((r) => r.key === row.key)) return Promise.resolve({ error: { code: "23505" } })
      rows.push(row)
      return Promise.resolve({ error: null })
    },
    update: (values: any) => {
      let rows = tables[name] ?? []
      const run = () => { rows.forEach((r) => Object.assign(r, values)); return { data: rows[0] ?? null, error: null } }
      const u: any = {
        eq: (k: string, v: any) => { rows = rows.filter((r) => r[k] === v); return u },
        select: () => u, maybeSingle: () => Promise.resolve(run()), then: (ok: any) => Promise.resolve(run()).then(ok),
      }
      return u
    },
    delete: () => ({ eq: (k: string, v: any) => { tables[name] = tables[name].filter((r) => r[k] !== v); return Promise.resolve({}) } }),
  }),
  rpc: (name: string, args: any) => Promise.resolve({
    data: name === "consume_ai_quota" ? !users.overLimit : name === "hold_workshop_seat" ? !tables.workshop_sessions[0].full : args.p_secret === "db-secret",
  }),
  auth: {
    getUser: (token: string) => Promise.resolve(users[token] ? { data: { user: users[token] } } : { data: {}, error: {} }),
    admin: { getUserById: (id: string) => Promise.resolve({ data: { user: Object.values(users).find((u) => u.id === id) } }) },
  },
})
