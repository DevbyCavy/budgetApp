import { Pressable, Text, View } from "react-native";
import { router } from "expo-router";
import { formatDate, formatMoney } from "@/lib/format";
import type { Goal } from "@/lib/types";
import { Muted, ProgressBar, styles, Tag } from "./components";
import { space } from "./theme";

/** The line under a goal that answers "when can I afford it?" */
export function goalTimeline(g: Goal): string {
  if (g.status === "achieved") return "Fully saved";
  if (g.status === "paused") return "Paused";
  if (g.targetDate) return `Target ${formatDate(g.targetDate)}`;
  if (g.estimatedDate) return `About ${formatDate(g.estimatedDate)} at your current pace`;
  return "Add money to see a date";
}

export function GoalCard({ goal }: { goal: Goal }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={() => router.push({ pathname: "/goal/[id]", params: { id: goal.id } })}
      style={({ pressed }) => [styles.card, pressed && { opacity: 0.7 }]}
    >
      <View style={styles.row}>
        <Text style={styles.title} numberOfLines={1}>
          {goal.name}
        </Text>
        {goal.status === "achieved" ? <Tag>Done</Tag> : goal.status === "paused" ? <Tag tone="muted">Paused</Tag> : null}
      </View>
      <ProgressBar pct={goal.progressPct} />
      <View style={[styles.row, { gap: space.sm }]}>
        <Muted>
          {formatMoney(goal.saved, goal.currency)} of {formatMoney(goal.price, goal.currency)}
        </Muted>
        <Muted>{goal.progressPct}%</Muted>
      </View>
      <Muted>{goalTimeline(goal)}</Muted>
    </Pressable>
  );
}
