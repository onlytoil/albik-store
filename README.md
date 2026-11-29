# Albik Store — E-commerce Demo

[![CI](https://github.com/onlytoil/albik-store/actions/workflows/ci.yml/badge.svg)](https://github.com/onlytoil/albik-store/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![Cloudflare](https://img.shields.io/badge/Cloudflare-F38020?logo=cloudflare&logoColor=white)
![Mode](https://img.shields.io/badge/Mode-Demo-blue)

Демонстрационная full-stack платформа с Telegram-ботом, асинхронным исполнением заказов и веб-админкой. Проект создан в учебных целях с помощью ИИ. **Это не действующий магазин: реальных платежей, криптовалютных операций и выдачи Telegram Stars нет.** Telegram Stars используются как условный товар в сценарии демонстрации. Проект не связан с Telegram официально.

## Возможности

- Telegram-бот: выбор условного получателя и количества, расчёт цены, подтверждение и имитация оплаты, история заказов.
- React-админка: обзор, заказы, клиенты, финансы, журнал событий, симулятор поставщика, настройки.
- Управление ассортиментом, наценкой, расчётной комиссией, минимальным курсом и обслуживанием без перезапуска.
- D1/SQLite, версионирование настроек, SQL-триггеры, индексы и миграции.
- Очередь с повторными попытками, блокировкой исполнения, восстановлением и журналированием; уведомления об ошибках в Telegram.
- Закрытый доступ к боту по TEST_USER_ID; админка защищена Basic Auth. Не предназначено для публичной коммерческой эксплуатации.


## Интерфейс

### Telegram-бот

Полный цикл демонстрационного заказа: выбор количества,
расчёт стоимости, подтверждение и автоматическое исполнение.

| Главное меню | Выбор количества |
|:---:|:---:|
| ![](docs/screenshots/bot-menu.png) | ![](docs/screenshots/bot-quantity.png) |

| Подтверждение заказа | Завершение заказа |
|:---:|:---:|
| ![](docs/screenshots/bot-confirmation.png) | ![](docs/screenshots/bot-completed.png) |

Все операции выполняются в демонстрационном режиме.


### Панель администратора

Обзор ключевых показателей и динамики демонстрационных заказов.

![Overview](docs/screenshots/overview.png)

### Финансовая аналитика

Расчёт условного оборота, себестоимости, комиссии и маржи.

![Finance](docs/screenshots/finance.png)

### Управление магазином

Настройка ассортимента, технического обслуживания и уведомлений.

![Settings](docs/screenshots/settings.png)

### Динамическое ценообразование

Управление наценкой, история изменений и калькулятор сценариев.

![Pricing](docs/screenshots/pricing.png)

> Все показатели получены в демонстрационном режиме. Реальные финансовые операции отсутствуют.

## Стек

TypeScript · grammY · Hono · Cloudflare Workers, D1, Queues, Cron · Drizzle ORM · React · Vite · Vitest · pnpm.

## Архитектура

```mermaid
flowchart LR
    U[Telegram: разрешённый тестовый пользователь] --> W[Worker / webhook]
    A[React Admin] --> H[Hono Admin API]
    W --> S[Заказы и тестовая оплата]
    S --> D[(D1 / SQLite)]
    H --> D
    S --> Q[Orders Queue]
    Q --> C[Consumer / блокировка]
    C --> M[Mock Provider: без сети]
    C --> D
    T[Cron] --> D
    T --> Q
    T --> N[Уведомления Telegram]
    C --> N
```

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> awaiting_test_payment
    draft --> cancelled
    draft --> expired
    awaiting_test_payment --> test_paid: Имитация платежа
    awaiting_test_payment --> expired
    test_paid --> test_completed: Локальное исполнение
    test_paid --> test_paid: Повтор обработки
```

Цена фиксируется при создании заказа; настройки влияют на новые расчёты. Симулятор проверяет только формат username, не существование аккаунта. Для цены используются условные константы 0,01515 USDT/Stars и 88,28 RUB/USDT; это не актуальные рыночные данные. Исторические таблицы сохраняются для совместимости миграций. Фактических денежных операций нет.

## Локальный запуск (Windows PowerShell)

Требуются Node.js 22.23+ и pnpm 10.x. В чистой копии `wrangler.example.jsonc` — шаблон только для локальной демонстрации; скопируйте его в `wrangler.jsonc`. В существующем проекте оставьте собственную конфигурацию без изменений.

```powershell
Copy-Item wrangler.example.jsonc wrangler.jsonc # только для чистой копии
Copy-Item .dev.vars.example .dev.vars # только если файла ещё нет
pnpm install --frozen-lockfile
pnpm admin:build
pnpm exec wrangler d1 migrations apply DB --local
pnpm typecheck
pnpm test
pnpm dev
```

В `.dev.vars` укажите собственный случайный пароль администратора длиной не менее 32 символов. Для Telegram дополнительно нужны BOT_TOKEN, WEBHOOK_SECRET и TEST_USER_ID. Для просмотра локальной админки токен бота не нужен. Без настроенного Telegram webhook бот локально не получает сообщения. Откройте `/admin/` на адресе, который покажет Wrangler; логин `admin`. Не публикуйте `.dev.vars`.

### Демо-данные

На отдельной локальной демонстрационной базе после миграций:

```powershell
pnpm exec wrangler d1 execute DB --local --file=./demo/seed.sql
```

Скрипт добавляет 21 завершённый условный заказ за последние три недели, шесть вымышленных клиентов и три отменённых заказа. Повторный запуск не создаёт дубликатов. Скрипт не предназначен для удалённой базы; не используйте `--remote`. Никакие заявки не отправляются в очередь.

## Структура

- `src/bot` — Telegram-сценарии и клавиатуры;
- `src/modules` — бизнес-логика, админ API, настройки и фоновые задачи;
- `src/providers/mock` — детерминированный симулятор;
- `src/database`, `drizzle` — схема и миграции;
- `admin/src` — веб-интерфейс;
- `test`, `*.test.ts` — регрессионные и интеграционные тесты;
- `demo` — локальные демонстрационные данные;
- `docs/PORTFOLIO.md` — сценарий демонстрации и описание для резюме.

## Проверки и ограничения

`pnpm typecheck`, `pnpm test`, `pnpm admin:build`. Полный прогон в реальном Workers runtime необходим перед релизом. Локальная симуляция поставщика не делает весь проект офлайн: Telegram Bot API и облачная инфраструктура требуют сети при использовании. Повторная доставка уведомлений при сетевых сбоях возможна. Basic Auth и ограничение тестового пользователя подходят для закрытой демонстрации, а не для открытой production-системы. Публичные скриншоты не должны содержать токенов, личных Telegram ID, реальных username или истории заказов.
