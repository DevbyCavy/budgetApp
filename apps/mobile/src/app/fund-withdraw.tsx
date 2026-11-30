import { useState } from "react";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { amountSchema, money, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney, today } from "@/lib/format";
import { useApiMutation, useEmergencyFunds } from "@/lib/queries";
import { AmountInput, Button, Card, Chips, ErrorText, Field, Loading, Muted, Screen } from "@/ui/components";

/**
 * Take money out of the emergency fund (decided 2026-11-30). It lands in the wallet as spendable
 * money, and the fund refills from the next incomes before any goal gets money.
 */
export default function FundWithdraw() {
  const params = useLocalSearchParams<{ currency?: string }>();
  const currency: Currency | null = params.currency === "USD" || params.currency === "ZiG" ? params.currency : null;
  const funds = useEmergencyFunds();
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(today());

  const withdraw = useApiMutation(() =>
    api("/emergency-fund/withdrawals", {
      method: "POST",
      body: { currency, amount: cleanAmount(amount), reason: reason.trim(), withdrawnOn: date },
    }),
  );

  if (!currency) return <Redirect href="/" />;
  if (!funds.data) return <Loading />;
  const fund = funds.data.find((f) => f.currency === currency);
  const saved = fund?.saved ?? "0.00";

  const clean = cleanAmount(amount);
  const isAmount = amountSchema.safeParse(clean).success;
  const tooMuch = isAmount && money(clean).gt(saved);
  const valid = isAmount && !tooMuch && reason.trim().length > 0;

  return (
    <Screen>
      <AmountInput value={amount} onChangeText={setAmount} prefix={currency === "USD" ? "$" : "ZiG"} />
      <Card>
        <Muted>
          {tooMuch
            ? `Only ${formatMoney(saved, currency)} is in your ${currency} emergency fund.`
            : `${formatMoney(saved, currency)} in your ${currency} emergency fund. The money goes to your wallet, and your next income refills the fund before any goal.`}
        </Muted>
      </Card>
      <Field label="Reason" value={reason} onChangeText={setReason} placeholder="e.g. Car repair" maxLength={500} />
      <Chips
        label="When"
        options={[
          { value: today(), label: "Today" },
          { value: today(-1), label: "Yesterday" },
        ]}
        value={date}
        onChange={setDate}
      />
      <ErrorText error={withdraw.error} />
      <Button
        title="Withdraw"
        variant="danger"
        disabled={!valid}
        loading={withdraw.isPending}
        onPress={() => withdraw.mutate(undefined, { onSuccess: () => router.back() })}
      />
    </Screen>
  );
}
