import Ionicons from "@expo/vector-icons/Ionicons";
import { router, Tabs } from "expo-router";
import { View, type ColorValue } from "react-native";
import { IconButton } from "@/ui/components";
import { colors, space } from "@/ui/theme";

type IconName = keyof typeof Ionicons.glyphMap;

function TabIcon({ name, color, size }: { name: IconName; color: ColorValue; size: number }) {
  // The tab bar always passes a string here; its type is the wider ColorValue.
  return <Ionicons name={name} color={color as string} size={size} />;
}

export default function TabLayout() {
  return (
    <Tabs
      screenOptions={{
        tabBarActiveTintColor: colors.primary,
        tabBarInactiveTintColor: colors.muted,
        tabBarStyle: { backgroundColor: colors.card, borderTopColor: colors.border },
        tabBarLabelStyle: { fontSize: 11, fontWeight: "600" },
        headerTintColor: colors.text,
        headerStyle: { backgroundColor: colors.background },
        headerShadowVisible: false,
        headerTitleStyle: { fontSize: 17, fontWeight: "600" },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      {/* Home draws its own greeting instead of a "Home" title. */}
      <Tabs.Screen
        name="index"
        options={{ title: "Home", headerShown: false, tabBarIcon: (p) => <TabIcon name="home-outline" {...p} /> }}
      />
      <Tabs.Screen
        name="goals"
        options={{
          title: "Goals",
          tabBarIcon: (p) => <TabIcon name="flag-outline" {...p} />,
          headerRight: () => (
            <View style={{ marginRight: space.lg }}>
              <IconButton icon="add" label="New goal" onPress={() => router.push("/goal-new")} />
            </View>
          ),
        }}
      />
      <Tabs.Screen
        name="activity"
        options={{ title: "Activity", tabBarIcon: (p) => <TabIcon name="list-outline" {...p} /> }}
      />
      <Tabs.Screen
        name="settings"
        options={{ title: "Settings", tabBarIcon: (p) => <TabIcon name="settings-outline" {...p} /> }}
      />
    </Tabs>
  );
}
