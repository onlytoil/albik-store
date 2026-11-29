import { useEffect, useState } from "react";

import {
    AreaChart,
    Area,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from "recharts";

type Metric = "revenue" | "profit" | "orders";

type DailyStats = {
    date: string;
    revenueKopecks: number;
    profitKopecks: number;
    orders: number;
};

const metrics = {
    revenue: "Оборот",
    profit: "Расчётная маржа",
    orders: "Оплаченные заказы",
};

export default function AnalyticsChart() {
    const [days, setDays] = useState(7);

    const [metric, setMetric] =
        useState<Metric>("revenue");

    const [rows, setRows] =
        useState<DailyStats[]>([]);

    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");

    useEffect(() => {
        const controller = new AbortController();

        async function load() {
            setLoading(true);
            setError("");

            try {
                const response = await fetch(
                    `/admin/api/analytics?days=${days}`,
                    {
                        signal: controller.signal,
                        cache: "no-store",
                    }
                );

                if (!response.ok) {
                    throw new Error(
                        `HTTP ${response.status}`
                    );
                }

                const data = await response.json();

                if (!controller.signal.aborted) {
                    setRows(data.chart);
                }

            } catch {
                if (!controller.signal.aborted) {
                    setError(
                        "Не удалось загрузить статистику"
                    );
                }
            } finally {
                if (!controller.signal.aborted) {
                    setLoading(false);
                }
            }
        }

        void load();

        return () => controller.abort();
    }, [days]);

    const chartData = rows.map(row => ({
        date: row.date.slice(5).split("-")
            .reverse().join("."),

        revenue: row.revenueKopecks / 100,
        profit: row.profitKopecks / 100,
        orders: row.orders,
    }));

    const total = chartData.reduce(
        (sum, row) => sum + row[metric],
        0
    );

    const color = metric === "profit"
        ? "#71d3a1"
        : "#8eb5f0";

    return (
        <section className="analytics">
            <div className="analytics-heading">
                <h2>Динамика магазина</h2>

                <div className="chart-switch">
                    {[7, 30, 90].map(period => (
                        <button
                            key={period}
                            onClick={() => setDays(period)}
                            className={
                                days === period
                                    ? "active"
                                    : ""
                            }
                        >
                            {period} дн.
                        </button>
                    ))}
                </div>
            </div>

            <div className="chart-switch metrics">
                {(Object.keys(metrics) as Metric[])
                    .map(item => (
                        <button
                            key={item}
                            onClick={() => setMetric(item)}
                            className={
                                metric === item
                                    ? "active"
                                    : ""
                            }
                        >
                            {metrics[item]}
                        </button>
                    ))}
            </div>

            {loading ? (
                <p>Загрузка статистики...</p>
            ) : error ? (
                <p className="error">{error}</p>
            ) : (
                <>
                    <div className="chart-total">
                        <span className="muted">
                            За выбранный период
                        </span>

                        <strong>
                            {total.toLocaleString("ru-RU", {
                                maximumFractionDigits: 2,
                            })}
                            {metric !== "orders" && " ₽"}
                        </strong>
                    </div>

                    <div className="chart-container">
                        <ResponsiveContainer
                            width="100%"
                            height="100%"
                        >
                            <AreaChart data={chartData}>
                                <defs>
                                    <linearGradient
                                        id="chartGradient"
                                        x1="0"
                                        y1="0"
                                        x2="0"
                                        y2="1"
                                    >
                                        <stop
                                            offset="0%"
                                            stopColor={color}
                                            stopOpacity={0.3}
                                        />
                                        <stop
                                            offset="100%"
                                            stopColor={color}
                                            stopOpacity={0}
                                        />
                                    </linearGradient>
                                </defs>

                                <CartesianGrid
                                    stroke="#303745"
                                    strokeDasharray="4 4"
                                    vertical={false}
                                />

                                <XAxis
                                    dataKey="date"
                                    stroke="#8995a8"
                                    tickLine={false}
                                    fontSize={12}
                                />

                                <YAxis
                                    stroke="#8995a8"
                                    tickLine={false}
                                    fontSize={12}
                                    allowDecimals={
                                        metric !== "orders"
                                    }
                                />

                                <Tooltip
                                    contentStyle={{
                                        background: "#202632",
                                        border: "1px solid #354052",
                                        borderRadius: "8px",
                                    }}
                                />

                                <Area
                                    type="monotone"
                                    dataKey={metric}
                                    name={metrics[metric]}
                                    stroke={color}
                                    strokeWidth={2}
                                    fill="url(#chartGradient)"
                                />
                            </AreaChart>
                        </ResponsiveContainer>
                    </div>
                </>
            )}
        </section>
    );
}