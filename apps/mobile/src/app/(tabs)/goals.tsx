import { router } from "expo-router";
import { useGoals } from "@/lib/queries";
import { Button, Card, ErrorText, Loading, Muted, Screen } from "@/ui/components";
import { GoalCard } from "@/ui/GoalCard";

const ORDER = { active: 0, paused: 1, achieved: 2 } as const;

/** "New goal" lives in the header (tabs/_layout.tsx); the empty state offers it directly. */
export default function Goals() {
  const goals = useGoals();
  if (goals.isPending) return <Loading />;
  const list = [...(goals.data ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

  return (
    <Screen refreshing={goals.isRefetching} onRefresh={() => goals.refetch()}>
      <ErrorText error={goals.error} />
      {list.length === 0 && !goals.error ? (
        <Card>
          <Muted>
            Add the things you want, with a price and how much they matter to you. Each time money comes in, the app puts
            some towards them and shows when you’ll be able to afford each one.
          </Muted>
          <Button title="Add your first goal" icon="add" onPress={() => router.push("/goal-new")} />
        </Card>
      ) : (
        list.map((g) => <GoalCard key={g.id} goal={g} />)
      )}
    </Screen>
  );
}
