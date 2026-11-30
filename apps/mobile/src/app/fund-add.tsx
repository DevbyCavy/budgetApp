import { useState } from "react";
import { Redirect, router, useLocalSearchParams } from "expo-router";
import { amountSchema, max, money, toAmountString, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney } from "@/lib/format";
import { useApiMutation, useEmergencyFunds, useProfile } from "@/lib/queries";
import { AmountInput, Button, Card, ErrorText, Loading, Muted, Screen } from "@/ui/components";

/**
 * Move spendable money into the emergency fund by hand, e.g. after converting currency.
 * Never past the target, the same as income's top-up.
 */
export default function FundAdd() {
  const params = useLocalSearchParams<{ currency?: string }>();
  const currency: Currency | null = params.currency === "USD" || params.currency === "ZiG" ? params.currency : null;
  const funds = useEmergencyFunds();
  const { data: profile } = useProfile();
  const [amount, setAmount] = useState("");

  const add = useApiMutation(() =>
    api("/emergency-fund/contributions", { method: "POST", body: { currency, amount: cleanAmount(amount) } }),
  );

  if (!currency) return <Redirect href="/" />;
  if (!funds.data || !profile) return <Loading />;
  const fund = funds.data.find((f) => f.currency === currency);
  if (!fund) return <Redirect href="/" />;

  const needed = toAmountString(max(money(0), money(fund.targetAmount).minus(fund.saved)));
  const spendable = profile.wallets.find((w) => w.currency === currency)?.balance ?? "0.00";
  const clean = cleanAmount(amount);
  const isAmount = amountSchema.safeParse(clean).success;
  const overTarget = isAmount && money(clean).gt(needed);
  const overWallet = isAmount && money(clean).gt(spendable);
  const valid = isAmount && !overTarget && !overWallet;

  return (
    <Screen>
      <AmountInput value={amount} onChangeText={setAmount} prefix={currency === "USD" ? "$" : "ZiG"} />
      <Card>
        <Muted>
          {overTarget
            ? `Only ${formatMoney(needed, currency)} more fills your ${currency} emergency fund.`
            : overWallet
              ? `That's more than the ${formatMoney(spendable, currency)} you can spend from ${currency}.`
              : `${formatMoney(needed, currency)} more fills the fund. You have ${formatMoney(spendable, currency)} spendable in ${currency}.`}
        </Muted>
      </Card>
      <ErrorText error={add.error} />
      <Button title="Add to fund" disabled={!valid} loading={add.isPending} onPress={() => add.mutate(undefined, { onSuccess: () => router.back() })} />
    </Screen>
  );
}
