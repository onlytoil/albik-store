import { DEFAULT_PACKAGES, StoreOrderUnavailable } from '../operations/settings.service';
import { and, eq, gt } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { orders } from "../../database/schema";
import type { calculatePrice } from "../pricing/pricing.service";

type Pricing = ReturnType<typeof calculatePrice>;

const ORDER_TTL = 5 * 60 * 1000;

export function createOrdersService(database: D1Database) {
    const db = drizzle(database);

    return {
        async createDraft(
            userId: number,
            recipient: string,
            quantity: number,
            pricing: Pricing,
            source: "package" | "custom" = "package"
        ) {
            const now = Date.now();

            const costKopecks = Math.ceil(
                pricing.costRub * 100
            );

            const priceKopecks = Math.round(
                pricing.finalPrice * 100
            );

            const feeKopecks = Math.ceil(
                pricing.fee * 100
            );

            const order = {
                id: crypto.randomUUID(),
                userId,
                recipient,
                quantity,

                status: "draft" as const,

                costUsdtMicros: Math.round(
                    pricing.costUsdt * 1000000
                ),

                usdtRate: pricing.usdtRate,
                costKopecks,
                priceKopecks,
                feeKopecks,

                expectedProfitKopecks:
                    priceKopecks - costKopecks - feeKopecks,

                createdAt: now,
                updatedAt: now,
                expiresAt: now + ORDER_TTL,
            };

            if (!Number.isSafeInteger(quantity) || quantity < 50 || quantity > 10000) throw new StoreOrderUnavailable();
            // Check the current settings inside the actual INSERT, not only at the bot UI.
            // The second statement cancels old drafts only if the new draft was inserted.
            const result = await database.batch([
                database.prepare(`INSERT INTO orders(id,user_id,recipient,quantity,status,cost_usdt_micros,usdt_rate,cost_kopecks,price_kopecks,fee_kopecks,expected_profit_kopecks,created_at,updated_at,expires_at)
                    SELECT ?,?,?,?,'draft',?,?,?,?,?,?,?,?,?
                    WHERE COALESCE((SELECT maintenance FROM store_operation_settings ORDER BY id DESC LIMIT 1),0)=0
                      AND ((?='custom' AND COALESCE((SELECT custom_enabled FROM store_operation_settings ORDER BY id DESC LIMIT 1),1)=1)
                        OR (?='package' AND EXISTS(SELECT 1 FROM json_each(COALESCE((SELECT packages_json FROM store_operation_settings ORDER BY id DESC LIMIT 1),?)) WHERE value=?)))
                      RETURNING id`).bind(order.id,userId,recipient,quantity,order.costUsdtMicros,order.usdtRate,costKopecks,priceKopecks,feeKopecks,order.expectedProfitKopecks,now,now,order.expiresAt,source,source,JSON.stringify(DEFAULT_PACKAGES),quantity),
                database.prepare(`UPDATE orders SET status='cancelled',updated_at=? WHERE user_id=? AND status='draft' AND id<>? AND EXISTS(SELECT 1 FROM orders WHERE id=?)`).bind(now,userId,order.id,order.id),
            ]);
            if (result[0].results.length !== 1) throw new StoreOrderUnavailable();

            return order;
        },

        async confirmOrder(
            orderId: string,
            userId: number
        ) {
            const now = Date.now();

            const [order] = await db.update(orders)
                .set({
                    status: "awaiting_test_payment",
                    updatedAt: now,
                })
                .where(and(
                    eq(orders.id, orderId),
                    eq(orders.userId, userId),
                    eq(orders.status, "draft"),
                    gt(orders.expiresAt, now)
                ))
                .returning();

            return order ?? null;
        },

        async cancelDrafts(userId: number) {
            await db.update(orders)
                .set({
                    status: "cancelled",
                    updatedAt: Date.now(),
                })
                .where(and(
                    eq(orders.userId, userId),
                    eq(orders.status, "draft")
                ));
        },
    };
}