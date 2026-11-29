import { eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/d1";
import { purchaseSessions } from "../../database/schema";

type Session = typeof purchaseSessions.$inferInsert;
type Stage = Session["stage"];

export function createStarsService(database: D1Database) {
    const db = drizzle(database);

    return {
        async getSession(userId: number) {
            const [session] = await db
                .select()
                .from(purchaseSessions)
                .where(eq(purchaseSessions.userId, userId))
                .limit(1);

            return session;
        },

        async setSession(
            userId: number,
            stage: Stage,
            recipient: string | null = null,
            quantity: number | null = null
        ) {
            const data = {
                stage,
                recipient,
                quantity,
                updatedAt: Date.now(),
            };

            await db.insert(purchaseSessions)
                .values({ userId, ...data })
                .onConflictDoUpdate({
                    target: purchaseSessions.userId,
                    set: data,
                });
        },

        async clearSession(userId: number) {
            await db.delete(purchaseSessions)
                .where(eq(purchaseSessions.userId, userId));
        },
    };
}