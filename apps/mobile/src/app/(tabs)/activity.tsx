import { Pressable, Text, View } from "react-native";
import { router, type Href } from "expo-router";
import { money } from "@budget/shared";
import { formatDate, formatMoney, SOURCE_LABELS, today } from "@/lib/format";
import { useActivity, type ActivityItem } from "@/lib/queries";
import { Card, ErrorText, Loading, Muted, Screen, styles } from "@/ui/components";
import { colors, space } from "@/ui/theme";

const DAYS = 60;

/**
 * How one entry reads in the list. `sign` is how it changed spendable money: "+" in, "−" out.
 * Income and expenses open their own screen to fix them; the rest are records only.
 */
function describe(item: ActivityItem): { title: string; detail?: string; sign: "+" | "−"; tone: string; href?: Href } {
  switch (item.kind) {
    case "income":
      return {
        title: SOURCE_LABELS[item.sourceType],
        detail: item.note ?? undefined,
        sign: "+",
        tone: colors.primary,
        href: { pathname: "/income/[id]", params: { id: item.id } },
      };
    case "expense":
      return {
        title: item.categoryName,
        detail: item.note ?? undefined,
        sign: "−",
        tone: colors.text,
        href: { pathname: "/expense/[id]", params: { id: item.id } },
      };
    case "goal_withdrawal":
      return { title: `From ${item.goalName}`, detail: item.reason, sign: "+", tone: colors.warning };
    case "goal_add":
      return { title: `Into ${item.goalName}`, detail: "Added by hand", sign: "−", tone: colors.muted };
    case "fund_withdrawal":
      return { title: "From emergency fund", detail: item.reason, sign: "+", tone: colors.warning };
    case "fund_add":
      return { title: "Into emergency fund", detail: "Added by hand", sign: "−", tone: colors.muted };
    case "conversion":
      return {
        title: `${item.fromCurrency} → ${item.toCurrency}`,
        detail: `Got ${formatMoney(item.toAmount, item.toCurrency)} at 1 USD = ${money(item.zigPerUsd).toString()} ZiG`,
        sign: "−",
        tone: colors.muted,
      };
  }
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
          <Muted>Nothing logged in the last {DAYS} days.</Muted>
        </Card>
      ) : (
        <Card title={`Last ${DAYS} days`}>
          {items.map((item) => {
            const d = describe(item);
            const row = (
              <>
                <View style={{ flexShrink: 1 }}>
                  <Text style={{ fontSize: 16, color: colors.text }} numberOfLines={1}>
                    {d.title}
                  </Text>
                  <Muted>{d.detail ? `${formatDate(item.date)} · ${d.detail}` : formatDate(item.date)}</Muted>
                </View>
                <Text style={[styles.rowValue, { fontWeight: "600", color: d.tone }]}>
                  {d.sign}
                  {formatMoney(item.amount, item.currency)}
                </Text>
              </>
            );
            const style = [styles.row, { paddingVertical: space.sm, minHeight: 44 }];
            return d.href ? (
              <Pressable
                key={`${item.kind}-${item.id}`}
                accessibilityRole="button"
                accessibilityHint={item.kind === "income" ? "Shows where it went, and lets you undo it" : "Lets you fix or delete it"}
                onPress={() => router.push(d.href!)}
                style={({ pressed }) => [...style, pressed && { opacity: 0.6 }]}
              >
                {row}
              </Pressable>
            ) : (
              <View key={`${item.kind}-${item.id}`} style={style} accessible>
                {row}
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
