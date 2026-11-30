import { useState } from "react";
import { Text } from "react-native";
import { router } from "expo-router";
import { amountSchema, convertAmount, money, toAmountString, zigPerUsdSchema, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney, today } from "@/lib/format";
import { useApiMutation, useLastConversion, useProfile } from "@/lib/queries";
import { AmountInput, Button, Card, Chips, ErrorText, Field, Loading, Muted, Row, Screen, styles } from "@/ui/components";

const OTHER: Record<Currency, Currency> = { USD: "ZiG", ZiG: "USD" };

/**
 * Move spendable money between the USD and ZiG wallets at the rate the user actually got
 * (decided 2026-11-30). The rate is always "1 USD = X ZiG", whichever way the money goes, and
 * the last one used is pre-filled.
 */
export default function Convert() {
  const { data: profile } = useProfile();
  const last = useLastConversion();
  if (!profile || last.isPending) return <Loading />;
  return <ConvertForm wallets={profile.wallets} lastRate={last.data?.zigPerUsd ?? ""} />;
}

function ConvertForm({ wallets, lastRate }: { wallets: { currency: Currency; balance: string }[]; lastRate: string }) {
  const [from, setFrom] = useState<Currency>("USD");
  const [amount, setAmount] = useState("");
  // Stored as "26.50000000"; show it without the trailing zeros.
  const [rate, setRate] = useState(lastRate ? money(lastRate).toString() : "");
  const to = OTHER[from];
  const wallet = wallets.find((w) => w.currency === from);

  const clean = cleanAmount(amount);
  const cleanRate = rate.trim().replace(",", ".");
  const isAmount = amountSchema.safeParse(clean).success;
  const isRate = zigPerUsdSchema.safeParse(cleanRate).success;
  const tooBig = isAmount && !!wallet && money(clean).gt(wallet.balance);
  const result = isAmount && isRate ? convertAmount(money(clean), from, to, money(cleanRate)) : null;
  const valid = !!result && result.gt(0) && !tooBig;

  const save = useApiMutation(() =>
    api("/wallets/convert", {
      method: "POST",
      body: { fromCurrency: from, toCurrency: to, amount: clean, zigPerUsd: cleanRate, convertedOn: today() },
    }),
  );

  return (
    <Screen>
      <Chips
        label="Convert"
        options={[
          { value: "USD" as Currency, label: "USD → ZiG" },
          { value: "ZiG" as Currency, label: "ZiG → USD" },
        ]}
        value={from}
        onChange={setFrom}
      />
      <AmountInput value={amount} onChangeText={setAmount} prefix={from === "USD" ? "$" : "ZiG"} />
      {wallet &&
        (tooBig ? (
          <Text style={styles.fieldError} accessibilityLiveRegion="polite">
            {`That's more than the ${formatMoney(wallet.balance, from)} you can spend from ${from}.`}
          </Text>
        ) : (
          <Muted>{`${formatMoney(wallet.balance, from)} spendable in ${from}`}</Muted>
        ))}
      <Field
        label="Rate: 1 USD = … ZiG"
        hint={lastRate ? "Your last rate. Change it to the rate you actually got." : "The rate you actually got, e.g. 26.5"}
        value={rate}
        onChangeText={setRate}
        keyboardType="decimal-pad"
        placeholder="e.g. 26.5"
        error={rate && !isRate ? "Enter a rate like 26.5" : null}
      />
      {result && (
        <Card>
          <Row label="You'll get" value={formatMoney(toAmountString(result), to)} strong />
          {result.lte(0) && <Muted>{"That's less than one cent. Enter a bigger amount."}</Muted>}
        </Card>
      )}
      <ErrorText error={save.error} />
      <Button title="Convert" disabled={!valid} loading={save.isPending} onPress={() => save.mutate(undefined, { onSuccess: () => router.back() })} />
    </Screen>
  );
}
