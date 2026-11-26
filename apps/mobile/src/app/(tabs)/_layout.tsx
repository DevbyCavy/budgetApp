import Ionicons from "@expo/vector-icons/Ionicons";
import { Tabs } from "expo-router";
import type { ColorValue } from "react-native";
import { colors } from "@/ui/theme";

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
        headerTintColor: colors.text,
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: "Home", tabBarIcon: (p) => <TabIcon name="home-outline" {...p} /> }} />
      <Tabs.Screen name="goals" options={{ title: "Goals", tabBarIcon: (p) => <TabIcon name="flag-outline" {...p} /> }} />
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
