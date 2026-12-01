import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { formatDate, formatMoney } from "@/lib/format";
import type { Goal } from "@/lib/types";
import { PressableScale, ProgressBar, styles, Tag } from "./components";
import { colors, space, type } from "./theme";

/** The line under a goal that answers "when can I afford it?" */
export function goalTimeline(g: Goal): string {
  if (g.status === "achieved") return "Fully saved";
  if (g.status === "paused") return "Paused";
  if (g.targetDate) return `Target ${formatDate(g.targetDate)}`;
  if (g.estimatedDate) return `About ${formatDate(g.estimatedDate)} at your current pace`;
  // Money is going in, but the API gives no date: over 100 years at this pace, or nothing lately.
  if (g.saved !== "0.00") return "Too far off to estimate at your current pace";
  return "Add money to see a date";
}

const open = (goal: Goal) => router.push({ pathname: "/goal/[id]", params: { id: goal.id } });

function StatusTag({ goal }: { goal: Goal }) {
  if (goal.status === "achieved") return <Tag>Done</Tag>;
  if (goal.status === "paused") return <Tag tone="muted">Paused</Tag>;
  return null;
}

/** A goal on the Goals tab: what's saved leads, then progress and the date it answers. */
export function GoalCard({ goal }: { goal: Goal }) {
  return (
    <PressableScale onPress={() => open(goal)} accessibilityHint="Opens the goal" style={[styles.card, { gap: space.sm }]}>
      <View style={styles.row}>
        <Text style={[type.bodyStrong, { flexShrink: 1 }]} numberOfLines={2}>
          {goal.name}
        </Text>
        <StatusTag goal={goal} />
      </View>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.xs, flexWrap: "wrap" }}>
        <Text style={[type.amount, { fontSize: 22, lineHeight: 28 }]}>{formatMoney(goal.saved, goal.currency)}</Text>
        <Text style={type.caption}>of {formatMoney(goal.price, goal.currency)}</Text>
      </View>
      <ProgressBar pct={goal.progressPct} />
      <View style={styles.row}>
        <Text style={[type.caption, { flexShrink: 1 }]}>{goalTimeline(goal)}</Text>
        <Text style={[type.caption, { color: colors.text, fontVariant: ["tabular-nums"] }]}>{goal.progressPct}%</Text>
      </View>
    </PressableScale>
  );
}

/** A compact goal line for lists inside a card (the dashboard). Tints while pressed. */
export function GoalRow({ goal }: { goal: Goal }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityHint="Opens the goal"
      onPress={() => open(goal)}
      style={({ pressed }) => [{ gap: space.sm, paddingVertical: space.md }, pressed && { opacity: 0.6 }]}
    >
      {/* Name on its own line, amounts below: big ZiG amounts and long names both need the width. */}
      <Text style={type.body} numberOfLines={2}>
        {goal.name}
      </Text>
      <View style={{ flexDirection: "row", alignItems: "baseline", gap: space.xs, flexWrap: "wrap" }}>
        <Text style={type.amount}>{formatMoney(goal.saved, goal.currency)}</Text>
        <Text style={type.caption}>of {formatMoney(goal.price, goal.currency)}</Text>
      </View>
      <ProgressBar pct={goal.progressPct} />
      <Text style={type.caption} numberOfLines={2}>
        {goalTimeline(goal)}
      </Text>
    </Pressable>
  );
}
