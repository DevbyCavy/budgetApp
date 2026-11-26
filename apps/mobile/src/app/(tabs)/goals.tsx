import { router } from "expo-router";
import { useGoals } from "@/lib/queries";
import { Button, Card, ErrorText, Loading, Muted, Screen } from "@/ui/components";
import { GoalCard } from "@/ui/GoalCard";

const ORDER = { active: 0, paused: 1, achieved: 2 } as const;

export default function Goals() {
  const goals = useGoals();
  if (goals.isPending) return <Loading />;
  const list = [...(goals.data ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

  return (
    <Screen refreshing={goals.isRefetching} onRefresh={() => goals.refetch()}>
      <Button title="New goal" onPress={() => router.push("/goal-new")} />
      <ErrorText error={goals.error} />
      {list.length === 0 && !goals.error ? (
        <Card>
          <Muted>
            Add the things you want, with a price and how much they matter to you. Each time money comes in, the app puts
            some towards them and shows when you’ll be able to afford each one.
          </Muted>
        </Card>
      ) : (
        list.map((g) => <GoalCard key={g.id} goal={g} />)
      )}
    </Screen>
  );
}
