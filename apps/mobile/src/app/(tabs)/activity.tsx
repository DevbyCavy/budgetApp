import { Fragment } from "react";
import { router, type Href } from "expo-router";
import { money } from "@budget/shared";
import { formatDate, formatMoney, SOURCE_LABELS, today } from "@/lib/format";
import { useActivity, type ActivityItem } from "@/lib/queries";
import { Card, Divider, ErrorText, ListRow, Loading, Muted, SectionHeader, Screen, type IconName } from "@/ui/components";
import { categoryIcon, SOURCE_ICONS } from "@/ui/icons";
import { space, type Tint } from "@/ui/theme";

const DAYS = 60;

interface RowView {
  icon: IconName;
  iconTint: Tint;
  title: string;
  subtitle?: string;
  value: string;
  valueTone: "text" | "positive" | "muted" | "warning";
  href?: Href;
}

/**
 * How one entry reads in the list. The sign on the amount is how it changed spendable money:
 * "+" in, "−" out. Income and expenses open their fix-it screens; the rest are records only.
 * Colours: income green, each spending category its own tint, money taken back out of goals or
 * the fund amber, money put in by hand teal, conversions blue.
 */
function describe(item: ActivityItem): RowView {
  const amount = formatMoney(item.amount, item.currency);
  switch (item.kind) {
    case "income": {
      const s = SOURCE_ICONS[item.sourceType];
      return {
        icon: s.icon,
        iconTint: s.tint,
        title: item.note || SOURCE_LABELS[item.sourceType],
        subtitle: item.note ? SOURCE_LABELS[item.sourceType] : undefined,
        value: `+${amount}`,
        valueTone: "positive",
        href: { pathname: "/income/[id]", params: { id: item.id } },
      };
    }
    case "expense": {
      const c = categoryIcon(item.categoryName);
      return {
        icon: c.icon,
        iconTint: c.tint,
        title: item.note || item.categoryName,
        subtitle: item.note ? item.categoryName : undefined,
        value: `−${amount}`,
        valueTone: "text",
        href: { pathname: "/expense/[id]", params: { id: item.id } },
      };
    }
    case "goal_withdrawal":
      return { icon: "arrow-undo-outline", iconTint: "amber", title: `From ${item.goalName}`, subtitle: item.reason, value: `+${amount}`, valueTone: "warning" };
    case "goal_add":
      return { icon: "flag-outline", iconTint: "teal", title: `Into ${item.goalName}`, subtitle: "Added by hand", value: `−${amount}`, valueTone: "muted" };
    case "fund_withdrawal":
      return { icon: "shield-outline", iconTint: "amber", title: "From emergency fund", subtitle: item.reason, value: `+${amount}`, valueTone: "warning" };
    case "fund_add":
      return { icon: "shield-checkmark-outline", iconTint: "teal", title: "Into emergency fund", subtitle: "Added by hand", value: `−${amount}`, valueTone: "muted" };
    case "conversion":
      return {
        icon: "swap-horizontal",
        iconTint: "blue",
        title: `${item.fromCurrency} to ${item.toCurrency}`,
        subtitle: `Got ${formatMoney(item.toAmount, item.toCurrency)} at ${money(item.zigPerUsd).toString()}`,
        value: `−${amount}`,
        valueTone: "muted",
      };
  }
}

/** "Today", "Yesterday", "Sat 29 Nov", or with the year when it isn't this year. */
function dayLabel(date: string): string {
  if (date === today()) return "Today";
  if (date === today(-1)) return "Yesterday";
  if (date.slice(0, 4) !== today().slice(0, 4)) return formatDate(date);
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, d!)).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

/** Entries grouped by day, newest first (the API already sorts them). */
function byDay(items: ActivityItem[]): [string, ActivityItem[]][] {
  const groups = new Map<string, ActivityItem[]>();
  for (const item of items) groups.set(item.date, [...(groups.get(item.date) ?? []), item]);
  return [...groups.entries()];
}

export default function Activity() {
  const activity = useActivity(today(-DAYS));
  if (activity.isPending) return <Loading />;
  const items = activity.data ?? [];

  return (
    <Screen refreshing={activity.isRefetching} onRefresh={() => activity.refetch()}>
      <ErrorText error={activity.error} />
      {items.length === 0 && !activity.error ? (
        <Card>
          <Muted>{`Nothing logged in the last ${DAYS} days. Income and expenses you add will show here.`}</Muted>
        </Card>
      ) : (
        byDay(items).map(([date, entries]) => (
          <Fragment key={date}>
            <SectionHeader title={dayLabel(date)} />
            <Card style={{ paddingVertical: space.xs, gap: 0 }}>
              {entries.map((item, i) => {
                const row = describe(item);
                return (
                  <Fragment key={`${item.kind}-${item.id}`}>
                    {i > 0 && <Divider />}
                    <ListRow
                      icon={row.icon}
                      iconTint={row.iconTint}
                      title={row.title}
                      subtitle={row.subtitle}
                      value={row.value}
                      valueTone={row.valueTone}
                      onPress={row.href ? () => router.push(row.href!) : undefined}
                      accessibilityHint={item.kind === "income" ? "Shows where it went, and lets you undo it" : "Lets you fix or delete it"}
                    />
                  </Fragment>
                );
              })}
            </Card>
          </Fragment>
        ))
      )}
    </Screen>
  );
}
