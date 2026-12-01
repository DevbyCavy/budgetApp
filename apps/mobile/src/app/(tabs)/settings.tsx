import { Fragment, useState } from "react";
import { Text, View } from "react-native";
import { router } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import { amountSchema, CURRENCIES, type Currency } from "@budget/shared";
import { api } from "@/lib/api";
import { cleanAmount, formatMoney } from "@/lib/format";
import { useAllocationRules, useApiMutation, useCategories, useEmergencyFunds, useProfile } from "@/lib/queries";
import { exportMyData } from "@/lib/exportData";
import { useSession } from "@/lib/session";
import type { AllocationRules } from "@/lib/types";
import { Button, Card, Chips, Divider, ErrorText, Field, ListRow, Loading, Muted, Row, Screen, SectionHeader } from "@/ui/components";
import { categoryIcon } from "@/ui/icons";
import { colors, space, type } from "@/ui/theme";

export default function Settings() {
  const { data: profile } = useProfile();
  const { signOut, userLabel } = useSession();
  if (!profile) return <Loading />;

  return (
    <Screen>
      <Card style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
        <View style={{ width: 48, height: 48, borderRadius: 24, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}>
          <Text style={{ color: colors.onPrimary, fontSize: 20, fontWeight: "700" }}>{profile.name.trim().charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={type.bodyStrong} numberOfLines={2}>
            {profile.name}
          </Text>
          <Text style={type.caption} numberOfLines={1}>
            {`${userLabel ?? ""} · ${profile.baseCurrency}`}
          </Text>
        </View>
      </Card>

      <SectionHeader title="How income is split" />
      <AllocationRulesCard />

      <SectionHeader title="Emergency fund" />
      <EmergencyFundCard baseCurrency={profile.baseCurrency} />

      <SectionHeader title="Spending categories" />
      <CategoriesCard baseCurrency={profile.baseCurrency} />

      <SectionHeader title="Your data" />
      <YourDataCard />

      <Button title="Sign out" variant="secondary" icon="log-out-outline" onPress={signOut} />
    </Screen>
  );
}

function YourDataCard() {
  // Plain mutation: exporting changes nothing, so no cached data needs refetching afterwards.
  const exportData = useMutation({ mutationFn: exportMyData });
  return (
    <Card style={{ paddingVertical: space.xs, gap: 0 }}>
      <ListRow
        icon="download-outline"
        title="Export my data"
        subtitle={exportData.isPending ? "Preparing your file…" : "Everything you've entered, as a file"}
        onPress={() => !exportData.isPending && exportData.mutate(undefined)}
      />
      <Divider />
      <ListRow icon="trash-outline" iconTone="danger" title="Delete account" subtitle="Removes your account and all its data" onPress={() => router.push("/delete-account")} />
      {exportData.error ? (
        <View style={{ paddingBottom: space.md }}>
          <ErrorText error={exportData.error} />
        </View>
      ) : null}
    </Card>
  );
}

function AllocationRulesCard() {
  const rules = useAllocationRules();
  if (!rules.data) return <Card>{rules.error ? <ErrorText error={rules.error} /> : <Loading />}</Card>;
  return <AllocationRulesForm key={`${rules.data.essentialsAmount}|${rules.data.goalsSharePct}`} rules={rules.data} />;
}

function AllocationRulesForm({ rules }: { rules: AllocationRules }) {
  const [essentials, setEssentials] = useState(rules.essentialsAmount);
  const [share, setShare] = useState(rules.goalsSharePct);
  const changed = (cleanAmount(essentials) || "0") !== rules.essentialsAmount || share !== rules.goalsSharePct;

  const save = useApiMutation(() =>
    api("/allocation-rules", { method: "PUT", body: { essentialsAmount: cleanAmount(essentials) || "0", goalsSharePct: share } }),
  );

  return (
    <Card>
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
      <Button title="Save" variant="secondary" disabled={!changed} loading={save.isPending} onPress={() => save.mutate(undefined)} />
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
  const valid = amountSchema.safeParse(cleanAmount(target)).success && cleanAmount(target) !== current?.targetAmount;

  return (
    <Card>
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

  const list = categories.data ?? [];
  return (
    <Card style={{ gap: 0 }}>
      {list.length === 0 && <Muted>Add categories like Rent, Food and Transport to log expenses.</Muted>}
      {list.map((c, i) => (
        <Fragment key={c.id}>
          {i > 0 && <Divider />}
          <ListRow
            icon={categoryIcon(c.name)}
            title={c.name}
            subtitle={c.currency}
            value={c.monthlyLimit ? `${formatMoney(c.monthlyLimit, c.currency)}/mo` : "No limit"}
            valueTone={c.monthlyLimit ? "text" : "muted"}
          />
        </Fragment>
      ))}
      <View style={{ gap: space.md, marginTop: list.length ? space.lg : space.md }}>
        <Field label="New category" value={name} onChangeText={setName} placeholder="e.g. Food" />
        <Field label="Monthly limit" value={limit} onChangeText={setLimit} keyboardType="decimal-pad" placeholder="Optional" />
        <Chips options={CURRENCIES.map((c) => ({ value: c, label: c }))} value={currency} onChange={setCurrency} />
        <ErrorText error={add.error} />
        <Button
          title="Add category"
          icon="add"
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
