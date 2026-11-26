import { useState } from "react";
import { amountSchema, CURRENCIES, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount } from "@/lib/format";
import { useApiMutation } from "@/lib/queries";
import { useSession } from "@/lib/session";
import { Button, Card, Chips, ErrorText, Field, Heading, LinkButton, Muted, Screen } from "@/ui/components";

const SHARES = [25, 50, 75, 100];

export default function Onboarding() {
  const { signOut } = useSession();
  const [name, setName] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [fundTarget, setFundTarget] = useState("");
  const [essentials, setEssentials] = useState("");
  const [share, setShare] = useState(50);
  const [formError, setFormError] = useState<string | null>(null);

  const save = useApiMutation(async () => {
    // Profile first: every other route needs it.
    await api("/me", { method: "PUT", body: { name: name.trim(), baseCurrency: currency } });
    if (fundTarget) {
      await api("/emergency-fund", { method: "PUT", body: { currency, targetAmount: cleanAmount(fundTarget) } });
    }
    await api("/allocation-rules", {
      method: "PUT",
      body: { essentialsAmount: essentials ? cleanAmount(essentials) : "0", goalsSharePct: share },
    });
  });

  function submit() {
    if (!name.trim()) return setFormError("Tell us your name");
    if (fundTarget && !amountSchema.safeParse(cleanAmount(fundTarget)).success) {
      return setFormError("The emergency fund target should be an amount like 500 or 500.00");
    }
    if (essentials && !/^\d{1,12}(\.\d{1,2})?$/.test(cleanAmount(essentials))) {
      return setFormError("Monthly essentials should be an amount like 300");
    }
    setFormError(null);
    save.mutate(undefined);
  }

  return (
    <Screen>
      <Heading>Let’s set you up</Heading>
      <Muted>Every time you log money in, the app splits it for you: essentials first, then your emergency fund, then your goals.</Muted>

      <Card title="About you">
        <Field label="Your name" value={name} onChangeText={setName} autoComplete="name" textContentType="name" />
        <Chips
          label="Main currency"
          options={CURRENCIES.map((c) => ({ value: c, label: c }))}
          value={currency}
          onChange={setCurrency}
        />
      </Card>

      <Card title="How to split your money">
        <Field
          label={`Monthly essentials (${currency})`}
          hint="Rent, food, transport. Set aside first, once a month."
          value={essentials}
          onChangeText={setEssentials}
          keyboardType="decimal-pad"
          placeholder="0"
        />
        <Field
          label={`Emergency fund target (${currency})`}
          hint="Topped up before any goal. You can change it later."
          value={fundTarget}
          onChangeText={setFundTarget}
          keyboardType="decimal-pad"
          placeholder="Optional"
        />
        <Chips
          label="Share of what's left that goes to goals"
          options={SHARES.map((s) => ({ value: s, label: `${s}%` }))}
          value={share}
          onChange={setShare}
        />
        <Muted>The rest stays in your wallet as money you’re free to spend.</Muted>
      </Card>

      <ErrorText error={formError ?? save.error} />
      <Button title="Start budgeting" onPress={submit} loading={save.isPending} />
      <LinkButton title="Use a different user ID" onPress={signOut} />
    </Screen>
  );
}
