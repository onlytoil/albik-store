export type StoreOperations = { packages: number[]; customEnabled: boolean; maintenance: boolean; alertsEnabled: boolean };
export type OperationsSnapshot = { version: number; updatedAt: number | null; settings: StoreOperations };
export const DEFAULT_PACKAGES = [50,100,250,500,1000,2500,5000,10000];
const defaults = (): StoreOperations => ({ packages: [...DEFAULT_PACKAGES], customEnabled: true, maintenance: false, alertsEnabled: true });
export function validateOperations(input: unknown): StoreOperations | null {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
    const x = input as Record<string, unknown>;
    if (!Array.isArray(x.packages) || x.packages.length < 1 || x.packages.length > 20 || !x.packages.every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 50 && n <= 10000) || new Set(x.packages).size !== x.packages.length || typeof x.customEnabled !== 'boolean' || typeof x.maintenance !== 'boolean' || typeof x.alertsEnabled !== 'boolean') return null;
    return { packages: [...x.packages].sort((a,b)=>a-b), customEnabled:x.customEnabled, maintenance:x.maintenance, alertsEnabled:x.alertsEnabled };
}
type Row = { version: number; updatedAt: number; packagesJson: string; customEnabled: number; maintenance: number; alertsEnabled: number };
const columns = 'id AS version, created_at AS updatedAt, packages_json AS packagesJson, custom_enabled AS customEnabled, maintenance, alerts_enabled AS alertsEnabled';
function readRow(row: Row): OperationsSnapshot {
    if (![row.customEnabled,row.maintenance,row.alertsEnabled].every(n=>n===0||n===1)) throw new Error('Invalid operations flags');
    const settings = validateOperations({packages:JSON.parse(row.packagesJson),customEnabled:row.customEnabled===1,maintenance:row.maintenance===1,alertsEnabled:row.alertsEnabled===1});
    if (!settings) throw new Error('Invalid stored operations settings');
    return {version:row.version,updatedAt:row.updatedAt,settings};
}
export async function getOperations(db: D1Database): Promise<OperationsSnapshot> {
    const row=await db.prepare(`SELECT ${columns} FROM store_operation_settings ORDER BY id DESC LIMIT 1`).first<Row>();
    return row ? readRow(row) : {version:0,updatedAt:null,settings:defaults()};
}
export async function saveOperations(db: D1Database, version: number, input: StoreOperations): Promise<OperationsSnapshot|null> {
    const x=validateOperations(input);
    if (!x || !Number.isSafeInteger(version) || version<0) throw new Error('Invalid operations settings');
    const row=await db.prepare(`INSERT INTO store_operation_settings(packages_json,custom_enabled,maintenance,alerts_enabled,created_at)
        SELECT ?,?,?,?,? WHERE COALESCE((SELECT MAX(id) FROM store_operation_settings),0)=? RETURNING ${columns}`)
        .bind(JSON.stringify(x.packages),Number(x.customEnabled),Number(x.maintenance),Number(x.alertsEnabled),Date.now(),version).first<Row>();
    return row ? readRow(row) : null;
}
export class StoreOrderUnavailable extends Error {
    constructor() { super('New order unavailable'); this.name='StoreOrderUnavailable'; }
}
