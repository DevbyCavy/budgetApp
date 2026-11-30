import { useState } from "react";
import { View } from "react-native";
import { router } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { amountSchema, CURRENCIES, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney } from "@/lib/format";
import { useAllocationRules, useApiMutation, useCategories, useEmergencyFunds, useProfile } from "@/lib/queries";
import { exportMyData } from "@/lib/exportData";
import { useSession } from "@/lib/session";
import type { AllocationRules } from "@/lib/types";
import { Button, Card, Chips, ErrorText, Field, Loading, Muted, Row, Screen } from "@/ui/components";
import { space } from "@/ui/theme";

export default function Settings() {
  const { data: profile } = useProfile();
  const { signOut, userLabel } = useSession();
  if (!profile) return <Loading />;

  return (
    <Screen>
      <AllocationRulesCard />
      <EmergencyFundCard baseCurrency={profile.baseCurrency} />
      <CategoriesCard baseCurrency={profile.baseCurrency} />
      <Card title="Account">
        <Row label="Name" value={profile.name} />
        <Row label="Main currency" value={profile.baseCurrency} />
        <Row label="Signed in as" value={userLabel ?? ""} />
        <Button title="Sign out" variant="secondary" onPress={signOut} />
      </Card>
      <YourDataCard />
    </Screen>
  );
}

function YourDataCard() {
  // Plain mutation: exporting changes nothing, so no cached data needs refetching afterwards.
  const exportData = useMutation({ mutationFn: exportMyData });
  return (
    <Card title="Your data">
      <Muted>{"Download everything you've entered as a file, or delete your account and all its data."}</Muted>
      <ErrorText error={exportData.error} />
      <Button title="Export my data" variant="secondary" loading={exportData.isPending} onPress={() => exportData.mutate(undefined)} />
      <Button title="Delete account" variant="danger" onPress={() => router.push("/delete-account")} />
    </Card>
  );
}

function AllocationRulesCard() {
  const rules = useAllocationRules();
  if (!rules.data) return <Card title="How income is split">{rules.error ? <ErrorText error={rules.error} /> : <Loading />}</Card>;
  return <AllocationRulesForm rules={rules.data} />;
}

function AllocationRulesForm({ rules }: { rules: AllocationRules }) {
  const [essentials, setEssentials] = useState(rules.essentialsAmount);
  const [share, setShare] = useState(rules.goalsSharePct);

  const save = useApiMutation(() =>
    api("/allocation-rules", { method: "PUT", body: { essentialsAmount: cleanAmount(essentials) || "0", goalsSharePct: share } }),
  );

  return (
    <Card title="How income is split">
      <Field
        label={`Monthly essentials (${rules.currency})`}
        hint="Reserved once a month from income in your main currency."
        value={essentials}
        onChangeText={setEssentials}
        keyboardType="decimal-pad"
      />
      <Chips
        label="Share of what's left that goes to goals"
        options={[25, 50, 75, 100].map((s) => ({ value: s, label: `${s}%` }))}
        value={share}
        onChange={setShare}
      />
      <ErrorText error={save.error} />
      <Button title={save.isSuccess ? "Saved" : "Save"} variant="secondary" loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </Card>
  );
}

function EmergencyFundCard({ baseCurrency }: { baseCurrency: Currency }) {
  const funds = useEmergencyFunds();
  const [currency, setCurrency] = useState<Currency>(baseCurrency);
  const current = funds.data?.find((f) => f.currency === currency);
  // Show the saved target whenever the currency or saved value changes, until the user edits it.
  const [edited, setEdited] = useState<{ key: string; value: string } | null>(null);
  const key = `${currency}|${current?.targetAmount ?? ""}`;
  const target = edited?.key === key ? edited.value : (current?.targetAmount ?? "");
  const setTarget = (value: string) => setEdited({ key, value });

  const save = useApiMutation(() =>
    api("/emergency-fund", { method: "PUT", body: { currency, targetAmount: cleanAmount(target) } }),
  );
  const valid = amountSchema.safeParse(cleanAmount(target)).success;

  return (
    <Card title="Emergency fund">
      <Muted>Always topped up before any goal.</Muted>
      <Chips options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={currency} onChange={setCurrency} />
      {current && <Row label="Saved so far" value={formatMoney(current.saved, currency)} />}
      <Field label={`Target (${currency})`} value={target} onChangeText={setTarget} keyboardType="decimal-pad" placeholder="e.g. 500" />
      <ErrorText error={save.error} />
      <Button title="Save target" variant="secondary" disabled={!valid} loading={save.isPending} onPress={() => save.mutate(undefined)} />
    </Card>
  );
}

function CategoriesCard({ baseCurrency }: { baseCurrency: Currency }) {
  const categories = useCategories();
  const [name, setName] = useState("");
  const [limit, setLimit] = useState("");
  const [currency, setCurrency] = useState<Currency>(baseCurrency);

  const add = useApiMutation(() =>
    api("/categories", {
      method: "POST",
      body: { name: name.trim(), currency, monthlyLimit: limit ? cleanAmount(limit) : null },
    }),
  );

  return (
    <Card title="Spending categories">
      {categories.data?.length === 0 && <Muted>Add categories like Rent, Food and Transport to log expenses.</Muted>}
      {categories.data?.map((c) => (
        <Row
          key={c.id}
          label={`${c.name} (${c.currency})`}
          value={c.monthlyLimit ? `${formatMoney(c.monthlyLimit, c.currency)}/mo` : "No limit"}
        />
      ))}
      <View style={{ gap: space.md, marginTop: space.sm }}>
        <Field label="New category" value={name} onChangeText={setName} placeholder="e.g. Food" />
        <Field label="Monthly limit" value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="Optional" />
        <Chips options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={currency} onChange={setCurrency} />
        <ErrorText error={add.error} />
        <Button
          title="Add category"
          variant="secondary"
          disabled={!name.trim()}
          loading={add.isPending}
          onPress={() =>
            add.mutate(undefined, {
              onSuccess: () => {
                setName("");
                setLimit("");
              },
            })
          }
        />
      </View>
    </Card>
  );
}
