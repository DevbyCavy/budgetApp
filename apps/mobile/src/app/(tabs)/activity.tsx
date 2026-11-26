import { Text, View } from "react-native";
import { formatDate, formatMoney, SOURCE_LABELS, today } from "@/lib/format";
import { useActivity } from "@/lib/queries";
import { Card, ErrorText, Loading, Muted, Screen, styles } from "@/ui/components";
import { colors, space } from "@/ui/theme";

const DAYS = 60;

export default function Activity() {
  const activity = useActivity(today(-DAYS));
  if (activity.isPending) return <Loading />;
  const items = activity.data ?? [];

  return (
    <Screen refreshing={activity.isRefetching} onRefresh={() => activity.refetch()}>
      <ErrorText error={activity.error} />
      {items.length === 0 && !activity.error ? (
        <Card>
          <Muted>Nothing logged in the last {DAYS} days.</Muted>
        </Card>
      ) : (
        <Card title={`Last ${DAYS} days`}>
          {items.map((item) => {
            const income = item.kind === "income";
            return (
              <View key={`${item.kind}-${item.id}`} style={[styles.row, { paddingVertical: space.xs }]}>
                <View style={{ flexShrink: 1 }}>
                  <Text style={{ fontSize: 16, color: colors.text }} numberOfLines={1}>
                    {income ? SOURCE_LABELS[item.sourceType] : item.categoryName}
                    {item.note ? ` · ${item.note}` : ""}
                  </Text>
                  <Muted>{formatDate(item.date)}</Muted>
                </View>
                <Text style={[styles.rowValue, { fontWeight: "600", color: income ? colors.primary : colors.text }]}>
                  {income ? "+" : "−"}
                  {formatMoney(item.amount, item.currency)}
                </Text>
              </View>
            );
          })}
        </Card>
      )}
    </Screen>
  );
}
