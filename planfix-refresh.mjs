import {setTimeout as delay} from 'node:timers/promises';

const clock = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Jerusalem', dateStyle: 'short', timeStyle: 'medium'
});
const boardNames = ['apartments','finance','clients','payers'];

export function createReader({token, origin, filters, request = fetch, spacing = 1100}) {
  const base = new URL(origin);
  if (base.protocol !== 'https:' || base.username || base.password ||
      !/^[a-z0-9-]+\.planfix\.(ua|com)$/.test(base.hostname)) throw Error('Invalid CRM origin');
  for (const key of boardNames) {
    if (!/^[1-9]\d*$/.test(filters[key])) throw Error('Missing board filter');
  }
  let lastStart = 0;
  async function list(parameters) {
    await delay(Math.max(0, lastStart + spacing - Date.now()));
    lastStart = Date.now();
    const response = await request(new URL('/rest/task/list', base), {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12000),
      headers: {'Content-Type':'application/json', Authorization:'Bearer '+token},
      body: JSON.stringify(parameters)
    });
    if (!response.ok) throw Error('CRM request failed');
    const data = await response.json();
    if (data.result !== 'success' || !Array.isArray(data.tasks)) throw Error('Invalid task list');
    return data.tasks;
  }
  async function count(filterId) {
    const ids = new Set();
    for (let offset = 0; offset < 100000; offset += 100) {
      const rows = await list({filterId:String(filterId), fields:'id', pageSize:100, offset,
        resultOrder:[{field:'id',direction:'asc'}]});
      if (rows.length > 100) throw Error('Invalid page size');
      for (const row of rows) {
        if (!Number.isSafeInteger(row.id) || row.id <= 0 || ids.has(row.id)) throw Error('Invalid task list');
        ids.add(row.id);
      }
      if (rows.length < 100) return ids.size;
    }
    throw Error('Incomplete task list');
  }
  return async function pull(snapshot) {
    const counts = {}, failed = [], statuses = {};
    for (const key of boardNames) {
      try { counts[key] = await count(filters[key]); }
      catch { failed.push(key); }
    }
    const recent = (snapshot.bot?.history || []).slice(0,20);
    if (recent.length) {
      try {
        const expected = new Map(recent.map(([at,id]) => [String(id),at]));
        const rows = await list({fields:'id,status',offset:0,pageSize:100,
          filters:[{type:57,operator:'equal',value:[...expected.keys()].map(Number)}]});
        if (rows.length !== expected.size) throw Error('Incomplete status read');
        const seen = new Set();
        for (const row of rows) {
          const id = String(row.id), name = row.status?.name;
          if (!expected.has(id) || seen.has(id) || typeof name !== 'string' || !name.trim())
            throw Error('Invalid status');
          seen.add(id);
        }
        for (const row of rows) statuses[row.id] = {at:expected.get(String(row.id)), status:row.status.name};
      } catch { failed.push('serviceCalls'); }
    }
    if (!Object.keys(counts).length && !Object.keys(statuses).length) throw Error('No verified data');
    const at = clock.format(new Date());
    const updated = structuredClone(snapshot);
    for (const [key,n] of Object.entries(counts)) {
      const history = updated.planfixBoards[key];
      if (!Array.isArray(history)) throw Error('Invalid history');
      updated.planfixBoards[key] = [...history.filter(([t]) => t.slice(0,10) !== at.slice(0,10)),[at,n]];
    }
    if (Object.keys(statuses).length) {
      updated.liveCallStatuses = Object.fromEntries(Object.entries(statuses).map(([id,r]) => [id,{...r,checkedAt:at}]));
    }
    updated.manualRefresh = {at, boards:Object.keys(counts).length, statuses:Object.keys(statuses).length, failed};
    return updated;
  };
}
