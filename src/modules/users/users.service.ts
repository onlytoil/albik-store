import { drizzle } from "drizzle-orm/d1";
import { users } from "../../database/schema";

export async function registerUser(
    database: D1Database,
    user: {
        id: number;
        username?: string;
    }
) {
    const db = drizzle(database);
    const now = Date.now();

    await db.insert(users)
        .values({
            id: user.id,
            username: user.username ?? null,
            createdAt: now,
            updatedAt: now,
        })
        .onConflictDoUpdate({
            target: users.id,
            set: {
                username: user.username ?? null,
                updatedAt: now,
            },
        });
}