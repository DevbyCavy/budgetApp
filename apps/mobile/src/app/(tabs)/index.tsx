import { Fragment, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { amountSchema, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney } from "@/lib/format";
import { useApiMutation, useDashboard, useProfile } from "@/lib/queries";
import {
  Button,
  Card,
  Divider,
  ErrorText,
  Field,
  IconButton,
  IconCircle,
  LinkButton,
  Loading,
  Muted,
  ProgressBar,
  SectionHeader,
  Screen,
  styles,
} from "@/ui/components";
import { GoalRow } from "@/ui/GoalCard";
import { colors, gradient, space, type } from "@/ui/theme";

const DASHBOARD_GOALS = 3;

/**
 * The balance, always on one line: big ZiG amounts would otherwise break across two lines on a
 * small phone. Size steps down with length, and iOS shrinks it further to fit if needed.
 */
function Headline({ text }: { text: string }) {
  const fontSize = text.length <= 10 ? 40 : text.length <= 13 ? 34 : text.length <= 16 ? 28 : 24;
  return (
    <Text
      style={[type.display, { fontSize, lineHeight: Math.round(fontSize * 1.15), color: gradient.onGradient }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.6}
      accessibilityLabel={`${text} free to spend`}
    >
      {text}
    </Text>
  );
}

/**
 * Shown until there's an emergency fund target. The fund is filled before any goal, so it's
 * the first thing worth setting up, and setting it right here saves a trip to Settings.
 */
function EmergencyFundPrompt({ currency }: { currency: Currency }) {
  const [target, setTarget] = useState("");
  const clean = cleanAmount(target);
  const valid = amountSchema.safeParse(clean).success;
  const save = useApiMutation(() => api("/emergency-fund", { method: "PUT", body: { currency, targetAmount: clean } }));

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <IconCircle icon="shield-outline" tone="positive" />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={type.bodyStrong}>Start your emergency fund</Text>
          <Text style={type.caption}>Topped up first from every income, so an emergency doesn’t undo your goals.</Text>
        </View>
      </View>
      <Field
        label={`Target (${currency})`}
        hint="Many people start with one month of essentials."
        value={target}
        onChangeText={setTarget}
        keyboardType="decimal-pad"
        placeholder="e.g. 500"
      />
      <ErrorText error={save.error} />
      <Button title="Set target" disabled={!valid} loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </Card>
  );
}

/**
 * Home. One focal point (what you can spend), then the two actions you take most, then where
 * your saving stands: emergency fund, top goals, and this month.
 */
export default function Home() {
  const insets = useSafeAreaInsets();
  const { data: profile } = useProfile();
  const dashboard = useDashboard();
  if (dashboard.isPending) return <Loading />;

  const d = dashboard.data;
  const activeGoals = d?.goals.filter((g) => g.status === "active") ?? [];
  const base = profile?.baseCurrency ?? "USD";
  const mainWallet = d?.wallets.find((w) => w.currency === base);
  const otherWallets = d?.wallets.filter((w) => w.currency !== base && w.balance !== "0.00") ?? [];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const firstName = profile?.name.trim().split(/\s+/)[0] ?? "";

  return (
    <Screen refreshing={dashboard.isRefetching} onRefresh={() => dashboard.refetch()}>
      <View style={{ paddingTop: insets.top, flexDirection: "row", alignItems: "center", gap: space.md }}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={[type.body, { color: colors.muted }]}>{greeting},</Text>
          <Text style={type.title} accessibilityRole="header" numberOfLines={1}>
            {firstName}
          </Text>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Settings and account"
          onPress={() => router.navigate("/settings")}
          hitSlop={6}
          style={({ pressed }) => [styles.avatar, pressed && { opacity: 0.7 }]}
        >
          <Text style={styles.avatarText}>{firstName.charAt(0).toUpperCase()}</Text>
        </Pressable>
      </View>
      <ErrorText error={dashboard.error} />

      {d && (
        <>
          {/* The focal point: what you can spend, on the brand gradient. */}
          <LinearGradient colors={[...gradient.balance]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.balanceCard}>
            <View style={styles.cardHeader}>
              <Text style={[styles.cardTitle, { color: gradient.onGradientMuted }]}>Free to spend</Text>
              <IconButton icon="swap-horizontal" label="Convert currency" onPress={() => router.push("/convert")} onDark />
            </View>
            {mainWallet && <Headline text={formatMoney(mainWallet.balance, base)} />}
            {otherWallets.map((w) => (
              <Text key={w.id} style={[type.amount, { color: gradient.onGradientMuted }]}>
                {`+ ${formatMoney(w.balance, w.currency)}`}
              </Text>
            ))}
          </LinearGradient>

          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Button title="Income" icon="add" onPress={() => router.push("/add-income")} />
            </View>
            <View style={{ flex: 1 }}>
              <Button title="Expense" icon="remove" variant="secondary" onPress={() => router.push("/add-expense")} />
            </View>
          </View>

          {d.emergencyFunds.length === 0 && <EmergencyFundPrompt currency={base} />}

          {d.emergencyFunds.map((f) => (
            <Card key={f.currency}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <IconCircle icon="shield-checkmark-outline" tone="positive" />
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={type.bodyStrong}>{d.emergencyFunds.length > 1 ? `Emergency fund · ${f.currency}` : "Emergency fund"}</Text>
                  <Text style={type.caption}>
                    {f.progressPct >= 100
                      ? `${formatMoney(f.saved, f.currency)} · complete`
                      : `${formatMoney(f.saved, f.currency)} of ${formatMoney(f.targetAmount, f.currency)}`}
                  </Text>
                </View>
                <Text style={[type.amount, { color: f.progressPct >= 100 ? colors.positive : colors.text }]}>{f.progressPct}%</Text>
              </View>
              <ProgressBar pct={f.progressPct} />
              <View style={{ flexDirection: "row", gap: space.xl }}>
                {f.progressPct < 100 && (
                  <LinkButton title="Add money" onPress={() => router.push({ pathname: "/fund-add", params: { currency: f.currency } })} />
                )}
                {f.saved !== "0.00" && (
                  <LinkButton title="Withdraw" onPress={() => router.push({ pathname: "/fund-withdraw", params: { currency: f.currency } })} />
                )}
              </View>
            </Card>
          ))}

          <SectionHeader
            title="Goals"
            action={activeGoals.length > 0 ? <LinkButton title="See all" onPress={() => router.navigate("/goals")} /> : undefined}
          />
          {activeGoals.length === 0 ? (
            <Card>
              <Muted>No active goals yet. What are you saving towards?</Muted>
              <Button title="Add a goal" variant="secondary" onPress={() => router.push("/goal-new")} />
            </Card>
          ) : (
            <Card style={{ paddingVertical: space.xs, gap: 0 }}>
              {activeGoals.slice(0, DASHBOARD_GOALS).map((g, i) => (
                <Fragment key={g.id}>
                  {i > 0 && <Divider inset={0} />}
                  <GoalRow goal={g} />
                </Fragment>
              ))}
            </Card>
          )}

          <SectionHeader title="This month" />
          <Card>
            {d.month.totals.length === 0 ? (
              <Muted>Nothing logged this month yet.</Muted>
            ) : (
              d.month.totals.map((t) => (
                <View key={t.currency} style={{ flexDirection: "row", gap: space.lg }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={type.caption}>{`In · ${t.currency}`}</Text>
                    <Text style={[type.amount, { fontSize: 18, color: colors.positive }]}>{formatMoney(t.income, t.currency)}</Text>
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={type.caption}>{`Spent · ${t.currency}`}</Text>
                    <Text style={[type.amount, { fontSize: 18 }]}>{formatMoney(t.expenses, t.currency)}</Text>
                  </View>
                </View>
              ))
            )}
            {d.month.categories.filter((c) => c.monthlyLimit).length > 0 && <Divider inset={0} />}
            {d.month.categories
              .filter((c) => c.monthlyLimit)
              .map((c) => {
                const pct = Math.round((Number(c.spent) / Number(c.monthlyLimit)) * 100);
                return (
                  <View key={c.categoryId} style={{ gap: space.sm }}>
                    <View style={styles.row}>
                      <Text style={[type.body, { flexShrink: 1 }]} numberOfLines={1}>
                        {c.name}
                      </Text>
                      <Text style={[type.caption, { fontVariant: ["tabular-nums"] }, pct > 100 && { color: colors.warning, fontWeight: "600" }]}>
                        {`${formatMoney(c.spent, c.currency)} of ${formatMoney(c.monthlyLimit!, c.currency)}`}
                      </Text>
                    </View>
                    <ProgressBar pct={pct} tone={pct > 100 ? "warning" : "positive"} />
                  </View>
                );
              })}
          </Card>
        </>
      )}
    </Screen>
  );
}
