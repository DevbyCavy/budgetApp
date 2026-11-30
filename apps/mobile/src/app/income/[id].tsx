import { useState } from "react";
import { Alert, Text } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { api } from "@/lib/api";
import { formatDate, formatMoney, SOURCE_LABELS } from "@/lib/format";
import { useApiMutation, useIncome } from "@/lib/queries";
import type { IncomeDetail } from "@/lib/types";
import { Button, Card, ErrorText, Field, Loading, Muted, Row, Screen, styles } from "@/ui/components";

/**
 * A logged income: where its money went, its note, and "Undo". The API only undoes it when
 * nothing has built on it since, and explains why otherwise. A wrong amount or date is fixed by
 * undoing and logging it again, which this screen offers straight after.
 */
export default function IncomeScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const income = useIncome(id);
  if (income.isPending) return <Loading />;
  if (!income.data) {
    return (
      <Screen>
        <ErrorText error={income.error ?? "This income doesn’t exist any more."} />
      </Screen>
    );
  }
  return <IncomeDetails key={income.data.note ?? ""} income={income.data} />;
}

function IncomeDetails({ income }: { income: IncomeDetail }) {
  const [note, setNote] = useState(income.note ?? "");
  const m = (v: string) => formatMoney(v, income.currency);
  const a = income.allocation;
  const nonZero = (v: string) => v !== "0.00";

  const saveNote = useApiMutation(() => api(`/income/${income.id}`, { method: "PATCH", body: { note: note.trim() || null } }));
  const undo = useApiMutation(() => api(`/income/${income.id}`, { method: "DELETE" }));

  function logAgain() {
    router.replace({
      pathname: "/add-income",
      params: { amount: income.amount, currency: income.currency, sourceType: income.sourceType, receivedOn: income.receivedOn, note: income.note ?? "" },
    });
  }

  function confirmUndo() {
    Alert.alert(
      "Undo this income?",
      `${m(income.amount)} comes back out of your wallet, goals and emergency fund, exactly as it was split.`,
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Undo",
          style: "destructive",
          onPress: () =>
            undo.mutate(undefined, {
              onSuccess: () =>
                Alert.alert("Income undone", "Log it again with the right details?", [
                  { text: "Not now", style: "cancel", onPress: () => router.back() },
                  { text: "Log it again", onPress: logAgain },
                ]),
            }),
        },
      ],
    );
  }

  return (
    <Screen>
      <Card>
        <Text style={styles.big}>{m(income.amount)}</Text>
        <Muted>{`${SOURCE_LABELS[income.sourceType]} · ${formatDate(income.receivedOn)}`}</Muted>
      </Card>

      {a ? (
        <Card title="Where it went">
          {nonZero(a.essentials) && <Row label="Essentials" value={m(a.essentials)} />}
          {nonZero(a.emergencyFund) && <Row label="Emergency fund" value={m(a.emergencyFund)} />}
          {a.repayments.map((r) => (
            <Row key={r.withdrawalId} label={`Paid back to ${r.goalName}`} value={m(r.amount)} />
          ))}
          {a.goals.map((g) => (
            <Row key={g.goalId} label={g.goalName} value={m(g.amount)} />
          ))}
          <Row label="Free to spend" value={m(a.free)} strong />
        </Card>
      ) : null}

      <Card title="Note">
        <Field label="Note" value={note} onChangeText={setNote} placeholder="Optional" maxLength={500} />
        <ErrorText error={saveNote.error} />
        <Button
          title={saveNote.isSuccess ? "Saved" : "Save note"}
          variant="secondary"
          disabled={(note.trim() || null) === income.note}
          loading={saveNote.isPending}
          onPress={() => saveNote.mutate(undefined)}
        />
      </Card>

      <Card title="Logged by mistake?">
        <Muted>Undo takes it back out exactly as it was split. Then you can log it again with the right amount or date.</Muted>
        <ErrorText error={undo.error} />
        <Button title="Undo this income" variant="danger" loading={undo.isPending} onPress={confirmUndo} />
      </Card>
    </Screen>
  );
}
