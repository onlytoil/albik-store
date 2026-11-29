import {
    describe,
    it,
    expect,
    vi,
    beforeAll,
} from "vitest";

import { env } from "cloudflare:workers";
import { applyD1Migrations } from "cloudflare:test";

import {
    createOrdersService
} from "../src/modules/orders/orders.service";

import {
    createTestPaymentService
} from "../src/modules/payments/test-payment.service";

import {
    createFulfillmentService
} from "../src/modules/orders/fulfillment.service";

import {
    calculatePrice
} from "../src/modules/pricing/pricing.service";

const { DB, TEST_MIGRATIONS } = env as unknown as {
    DB: D1Database;
    TEST_MIGRATIONS: Parameters<
        typeof applyD1Migrations
    >[1];
};

const USER_ID = 100000001;

const ordersService = createOrdersService(DB);
const paymentService = createTestPaymentService(DB);

beforeAll(async () => {
    await applyD1Migrations(DB, TEST_MIGRATIONS);
});

async function createTestOrder() {
    const now = Date.now();

    await DB.prepare(`
        INSERT OR IGNORE INTO users (
            id,
            username,
            created_at,
            updated_at
        )
        VALUES (?, ?, ?, ?)
    `)
        .bind(USER_ID, "test_user", now, now)
        .run();

    const order = await ordersService.createDraft(
        USER_ID,
        "test_user",
        100,
        calculatePrice(1.515, 88.28)
    );

    const confirmed = await ordersService.confirmOrder(
        order.id,
        USER_ID
    );

    if (!confirmed) {
        throw new Error("Test order confirmation failed");
    }

    return order;
}

function createMockProvider() {
    return {
        checkRecipient: vi.fn().mockResolvedValue(true),

        getPrice: vi.fn().mockResolvedValue(1.515),

        testOrder: vi.fn().mockResolvedValue({
            priceUsdt: 1.515,
        }),
    };
}

describe("Test payments", () => {
    it("prevents duplicate payments", async () => {
        const order = await createTestOrder();

        const first = await paymentService.pay(
            order.id,
            USER_ID
        );

        const second = await paymentService.pay(
            order.id,
            USER_ID
        );

        expect(first).toBe(true);
        expect(second).toBe(false);

        const count = await DB.prepare(`
            SELECT COUNT(*) AS total
            FROM test_payments
            WHERE order_id = ?
        `)
            .bind(order.id)
            .first<{ total: number }>();

        expect(count?.total).toBe(1);
    });

    it("prevents concurrent duplicate payments", async () => {
        const order = await createTestOrder();

        const results = await Promise.all([
            paymentService.pay(order.id, USER_ID),
            paymentService.pay(order.id, USER_ID),
            paymentService.pay(order.id, USER_ID),
        ]);

        expect(
            results.filter(Boolean)
        ).toHaveLength(1);
    });

    it("rejects payment for another user's order", async () => {
        const order = await createTestOrder();

        const paid = await paymentService.pay(
            order.id,
            USER_ID + 1
        );

        expect(paid).toBe(false);
    });

    it("rejects expired orders", async () => {
        const order = await createTestOrder();

        await DB.prepare(`
            UPDATE orders
            SET expires_at = ?
            WHERE id = ?
        `)
            .bind(Date.now() - 1000, order.id)
            .run();

        const paid = await paymentService.pay(
            order.id,
            USER_ID
        );

        expect(paid).toBe(false);
    });
});

describe("Order fulfillment", () => {
    it("does not purchase the same order twice", async () => {
        const order = await createTestOrder();

        await paymentService.pay(order.id, USER_ID);

        const provider = createMockProvider();

        const service = createFulfillmentService(
            DB,
            provider
        );

        await service.fulfillTestOrder(
            order.id,
            USER_ID
        );

        await service.fulfillTestOrder(
            order.id,
            USER_ID
        );

        expect(provider.testOrder)
            .toHaveBeenCalledTimes(1);

        const result = await DB.prepare(`
            SELECT status FROM orders WHERE id = ?
        `)
            .bind(order.id)
            .first<{ status: string }>();

        expect(result?.status).toBe("test_completed");
    });

    it("rejects an actively locked order", async () => {
        const order = await createTestOrder();

        await paymentService.pay(order.id, USER_ID);

        await DB.prepare(`
            UPDATE orders
            SET test_lock_token = ?,
                test_lock_until = ?
            WHERE id = ?
        `)
            .bind(
                "another-worker",
                Date.now() + 60000,
                order.id
            )
            .run();

        const provider = createMockProvider();

        const service = createFulfillmentService(
            DB,
            provider
        );

        const completed = await service.fulfillTestOrder(
            order.id,
            USER_ID
        );

        expect(completed).toBe(false);
        expect(provider.testOrder).not.toHaveBeenCalled();
    });

    it("recovers an expired lock", async () => {
        const order = await createTestOrder();

        await paymentService.pay(order.id, USER_ID);

        await DB.prepare(`
            UPDATE orders
            SET test_lock_token = ?,
                test_lock_until = ?
            WHERE id = ?
        `)
            .bind(
                "expired-worker",
                Date.now() - 1000,
                order.id
            )
            .run();

        const provider = createMockProvider();

        const service = createFulfillmentService(
            DB,
            provider
        );

        const completed = await service.fulfillTestOrder(
            order.id,
            USER_ID
        );

        expect(completed).toBe(true);
        expect(provider.testOrder)
            .toHaveBeenCalledTimes(1);
    });
});

describe("Order audit logs", () => {
    it("records all order status changes", async () => {
        const order = await createTestOrder();

        await paymentService.pay(order.id, USER_ID);

        const service = createFulfillmentService(
            DB,
            createMockProvider()
        );

        await service.fulfillTestOrder(
            order.id,
            USER_ID
        );

        const { results } = await DB.prepare(`
            SELECT event, new_status
            FROM order_events
            WHERE order_id = ?
            ORDER BY id ASC
        `)
            .bind(order.id)
            .all<{
                event: string;
                new_status: string;
            }>();

        expect(
            results.map(event => event.new_status)
        ).toEqual([
            "draft",
            "awaiting_test_payment",
            "test_paid",
            "test_completed",
        ]);
    });
});