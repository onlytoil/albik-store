import { Bot, GrammyError } from "grammy";
import type { Context, InlineKeyboard } from "grammy";

import {
    createProfileService
} from "../modules/profile/profile.service";

import {
    profileKeyboard,
    historyKeyboard,
} from "./keyboards";

function formatRub(kopecks: number) {
    return (kopecks / 100).toLocaleString("ru-RU", {
        maximumFractionDigits: 2,
    }) + " ₽";
}

function formatDate(timestamp: number) {
    return new Date(timestamp).toLocaleString("ru-RU", {
        timeZone: "Asia/Yekaterinburg",
        dateStyle: "short",
        timeStyle: "short",
    });
}

function formatStatus(
    status: string,
    expiresAt: number
) {
    if (
        status === "awaiting_test_payment" &&
        expiresAt <= Date.now()
    ) {
        return "⌛ Срок оплаты истёк";
    }

    switch (status) {
        case "test_completed":
            return "✅ Выполнен (тест)";

        case "test_paid":
            return "⏳ Обрабатывается или ожидает проверки";

        case "awaiting_test_payment":
            return "💳 Ожидает тестовой оплаты";

        case "expired":
            return "⌛ Срок оплаты истёк";

        case "cancelled":
            return "❌ Отменён";

        default:
            return "Неизвестный статус";
    }
}

async function editMessage(
    ctx: Context,
    text: string,
    keyboard: InlineKeyboard
) {
    try {
        await ctx.editMessageText(text, {
            reply_markup: keyboard,
        });

    } catch (error) {
        if (
            error instanceof GrammyError &&
            error.error_code === 400 &&
            error.description.includes(
                "message is not modified"
            )
        ) {
            return;
        }

        throw error;
    }
}

export function registerProfileHandlers(
    bot: Bot,
    database: D1Database
) {
    const service = createProfileService(database);

    bot.callbackQuery("profile", async (ctx) => {
        if (ctx.chat?.type !== "private") return;

        await ctx.answerCallbackQuery();

        const stats = await service.getStats(
            ctx.from.id
        );

        const username = ctx.from.username
            ? `@${ctx.from.username}`
            : "Не указан";

        await editMessage(
            ctx,
            `👤 Личный профиль\n\n` +
            `Username: ${username}\n` +
            `ID: ${ctx.from.id}\n\n` +
            `📊 Статистика покупок\n\n` +
            `📦 Выполнено заказов: ${stats.totalOrders}\n` +
            `⭐ Приобретено Stars: ${stats.totalStars.toLocaleString("ru-RU")}\n` +
            `💳 Потрачено: ${formatRub(stats.totalSpent)}\n\n` +
            `🧪 Все показатели тестовые.`,
            profileKeyboard()
        );
    });

    bot.callbackQuery(
        /^history:(\d{1,6})$/,
        async (ctx) => {
            if (ctx.chat?.type !== "private") return;

            await ctx.answerCallbackQuery();

            const page = Number(ctx.match[1]);

            const result = await service.getHistory(
                ctx.from.id,
                page
            );

            const text = result.orders.map((order) => {
                return (
                    `📦 Заказ #${order.id.slice(0, 8)}\n` +
                    `⭐ ${order.quantity} Stars\n` +
                    `💳 ${formatRub(order.priceKopecks)}\n` +
                    `👤 @${order.recipient}\n` +
                    `📅 ${formatDate(order.createdAt)}\n` +
                    formatStatus(
                        order.status,
                        order.expiresAt
                    )
                );
            }).join("\n\n────────────\n\n");

            await editMessage(
                ctx,
                `📋 История покупок\n\n` +
                `🧪 Тестовые заказы\n\n` +
                (text || "На этой странице нет заказов."),
                historyKeyboard(
                    page,
                    result.hasNext
                )
            );
        }
    );

    bot.callbackQuery("noop", async (ctx) => {
        await ctx.answerCallbackQuery();
    });
}