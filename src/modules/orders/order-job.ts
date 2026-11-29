export type OrderJob = {
    orderId: string;
    userId: number;
};

export function isOrderJob(value: unknown): value is OrderJob {
    if (!value || typeof value !== 'object') return false;
    const job = value as Record<string, unknown>;
    return typeof job.orderId === 'string' && /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(job.orderId)
        && typeof job.userId === 'number' && Number.isSafeInteger(job.userId) && job.userId > 0;
}
