import { useState } from "react";
import { Text } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { amountSchema, isoDateSchema, money } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney, PRIORITIES, today } from "@/lib/format";
import { useApiMutation, useGoals } from "@/lib/queries";
import type { Goal, GoalStatus } from "@/lib/types";
import { Button, Card, Chips, ErrorText, Field, Loading, Muted, ProgressBar, Row, Screen, styles } from "@/ui/components";
import { goalTimeline } from "@/ui/GoalCard";

export default function GoalDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const goals = useGoals();
  const goal = goals.data?.find((g) => g.id === id);

  if (goals.isPending) return <Loading />;
  if (!goal) {
    return (
      <Screen>
        <ErrorText error={goals.error ?? "This goal doesn’t exist any more."} />
      </Screen>
    );
  }

  return (
    <Screen refreshing={goals.isRefetching} onRefresh={() => goals.refetch()}>
      <Stack.Screen options={{ title: goal.name }} />
      <Card>
        <Text style={styles.big}>{formatMoney(goal.saved, goal.currency)}</Text>
        <Muted>saved of {formatMoney(goal.price, goal.currency)}</Muted>
        <ProgressBar pct={goal.progressPct} />
        <Row label="Still to go" value={formatMoney(goal.remaining, goal.currency)} />
        <Muted>{goalTimeline(goal)}</Muted>
      </Card>

      {/* Keyed on the saved values so the form resets after each save or refetch. */}
      <PlanCard key={`${goal.priorityWeight}|${goal.targetDate}|${goal.status}`} goal={goal} />

      {money(goal.saved).gt(0) && <WithdrawCard goalId={goal.id} saved={goal.saved} currency={goal.currency} />}
    </Screen>
  );
}

function PlanCard({ goal }: { goal: Goal }) {
  const [weight, setWeight] = useState(goal.priorityWeight);
  const [targetDate, setTargetDate] = useState(goal.targetDate ?? "");
  const update = useApiMutation((body: { priorityWeight?: number; targetDate?: string | null; status?: GoalStatus }) =>
    api(`/goals/${goal.id}`, { method: "PATCH", body }),
  );

  const dateValid = targetDate === "" || isoDateSchema.safeParse(targetDate).success;
  const priorities = PRIORITIES.some((p) => p.value === goal.priorityWeight)
    ? PRIORITIES
    : [...PRIORITIES, { value: goal.priorityWeight, label: `Custom (${goal.priorityWeight})` }];

  return (
    <Card title="Plan">
      <Chips label="Priority" options={priorities} value={weight} onChange={setWeight} />
      <Field
        label="Need it by"
        hint="YYYY-MM-DD, or leave empty to get an estimated date instead."
        value={targetDate}
        onChangeText={setTargetDate}
        placeholder="No target date"
        autoCorrect={false}
      />
      <ErrorText error={update.error} />
      <Button
        title="Save changes"
        variant="secondary"
        disabled={!dateValid || (weight === goal.priorityWeight && targetDate === (goal.targetDate ?? ""))}
        loading={update.isPending}
        onPress={() => update.mutate({ priorityWeight: weight, targetDate: targetDate || null })}
      />
      {goal.status !== "achieved" && (
        <Button
          title={goal.status === "paused" ? "Resume goal" : "Pause goal"}
          variant="secondary"
          onPress={() => update.mutate({ status: goal.status === "paused" ? "active" : "paused" })}
        />
      )}
    </Card>
  );
}

function WithdrawCard({ goalId, saved, currency }: { goalId: string; saved: string; currency: "USD" | "ZiG" }) {
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const clean = cleanAmount(amount);
  const tooMuch = amountSchema.safeParse(clean).success && money(clean).gt(saved);
  const valid = amountSchema.safeParse(clean).success && !tooMuch && reason.trim().length > 0;

  const withdraw = useApiMutation(() =>
    api(`/goals/${goalId}/withdrawals`, {
      method: "POST",
      body: { amount: clean, reason: reason.trim(), withdrawnOn: today() },
    }),
  );

  return (
    <Card title="Emergency withdrawal">
      <Muted>Take money out for an emergency. It goes to your wallet, and future income pays the goal back first.</Muted>
      <Field label={`Amount (${currency})`} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
      {tooMuch && <Muted>Only {formatMoney(saved, currency)} is saved in this goal.</Muted>}
      <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. Doctor's visit" maxLength={500} />
      <ErrorText error={withdraw.error} />
      <Button
        title="Withdraw"
        variant="danger"
        disabled={!valid}
        loading={withdraw.isPending}
        onPress={() =>
          withdraw.mutate(undefined, {
            onSuccess: () => {
              setAmount("");
              setReason("");
            },
          })
        }
      />
    </Card>
  );
}
