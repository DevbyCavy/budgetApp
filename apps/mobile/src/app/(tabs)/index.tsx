import { Text, View } from "react-native";
import { router } from "expo-router";
import { formatMoney } from "@/lib/format";
import { useDashboard, useProfile } from "@/lib/queries";
import { Button, Card, ErrorText, LinkButton, Loading, Muted, ProgressBar, Row, Screen, styles } from "@/ui/components";
import { GoalCard } from "@/ui/GoalCard";
import { space } from "@/ui/theme";

export default function Home() {
  const { data: profile } = useProfile();
  const dashboard = useDashboard();
  if (dashboard.isPending) return <Loading />;

  const d = dashboard.data;
  const activeGoals = d?.goals.filter((g) => g.status === "active") ?? [];

  return (
    <Screen refreshing={dashboard.isRefetching} onRefresh={() => dashboard.refetch()}>
      <Text style={styles.heading}>Hi {profile?.name.split(" ")[0]}</Text>
      <ErrorText error={dashboard.error} />

      <View style={{ flexDirection: "row", gap: space.md }}>
        <View style={{ flex: 1 }}>
          <Button title="+ Income" onPress={() => router.push("/add-income")} />
        </View>
        <View style={{ flex: 1 }}>
          <Button title="− Expense" variant="secondary" onPress={() => router.push("/add-expense")} />
        </View>
      </View>

      {d && (
        <>
          <Card title="Free to spend" action={<LinkButton title="Convert" onPress={() => router.push("/convert")} />}>
            {d.wallets
              .filter((w) => w.currency === profile?.baseCurrency || w.balance !== "0.00")
              .map((w) => (
                <Text key={w.id} style={styles.big}>
                  {formatMoney(w.balance, w.currency)}
                </Text>
              ))}
          </Card>

          {d.emergencyFunds.map((f) => (
            <Card
              key={f.currency}
              title={`Emergency fund · ${f.currency}`}
              action={
                <View style={{ flexDirection: "row", gap: space.lg }}>
                  {f.progressPct < 100 && (
                    <LinkButton title="Add money" onPress={() => router.push({ pathname: "/fund-add", params: { currency: f.currency } })} />
                  )}
                  {f.saved !== "0.00" && (
                    <LinkButton
                      title="Withdraw"
                      onPress={() => router.push({ pathname: "/fund-withdraw", params: { currency: f.currency } })}
                    />
                  )}
                </View>
              }
            >
              <ProgressBar pct={f.progressPct} />
              <Muted>
                {formatMoney(f.saved, f.currency)} of {formatMoney(f.targetAmount, f.currency)}
                {f.progressPct >= 100 ? " · complete" : ""}
              </Muted>
            </Card>
          ))}

          <View style={{ gap: space.md }}>
            <View style={styles.cardHeader}>
              <Text style={styles.cardTitle}>Goals</Text>
            </View>
            {activeGoals.length === 0 ? (
              <Card>
                <Muted>No active goals yet. What are you saving towards?</Muted>
                <Button title="Add a goal" variant="secondary" onPress={() => router.push("/goal-new")} />
              </Card>
            ) : (
              activeGoals.map((g) => <GoalCard key={g.id} goal={g} />)
            )}
          </View>

          <Card title="This month">
            {d.month.totals.length === 0 ? (
              <Muted>Nothing logged this month yet.</Muted>
            ) : (
              d.month.totals.map((t) => (
                <View key={t.currency} style={{ gap: space.xs }}>
                  <Row label={`Income (${t.currency})`} value={formatMoney(t.income, t.currency)} />
                  <Row label={`Spent (${t.currency})`} value={formatMoney(t.expenses, t.currency)} />
                </View>
              ))
            )}
            {d.month.categories
              .filter((c) => c.monthlyLimit)
              .map((c) => {
                const pct = Math.round((Number(c.spent) / Number(c.monthlyLimit)) * 100);
                return (
                  <View key={c.categoryId} style={{ gap: space.xs }}>
                    <Row label={c.name} value={`${formatMoney(c.spent, c.currency)} / ${formatMoney(c.monthlyLimit!, c.currency)}`} />
                    <ProgressBar pct={pct} tone={pct > 100 ? "warning" : "primary"} />
                  </View>
                );
              })}
          </Card>
        </>
      )}
    </Screen>
  );
}
