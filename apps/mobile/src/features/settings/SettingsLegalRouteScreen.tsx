import { useNavigation } from "@react-navigation/native";
import { M3_CODE_PRIVACY_URL, T3_CONNECT_LEGAL_URL } from "@t3tools/shared/forkLinks";
import { useGT } from "gt-react-native";
import { View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text } from "../../components/ui/AppText";
import { ScreenScrollView } from "../../components/ui/ScreenScrollView";
import { SheetHeader } from "../../components/ui/SheetHeader";
import { tryOpenExternalUrl } from "../../lib/openExternalUrl";
import { hasCloudPublicConfig } from "../cloud/publicConfig";
import { SettingsRow } from "./components/SettingsRow";
import { SettingsSection } from "./components/SettingsSection";

/**
 * M3 Code fork: T3 Code's documents describe usage data that M3 Code does not send, so this page
 * says what M3 Code does and contacts nobody. T3's documents apply to T3 Connect only.
 */
export function SettingsLegalRouteScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  return (
    <View className="flex-1 bg-sheet">
      <SheetHeader
        title={gt({ context: "legal documents page title" })`Legal`}
        onClose={() => navigation.goBack()}
      />
      <ScreenScrollView
        contentInsetAdjustmentBehavior="automatic"
        contentContainerClassName="gap-6 px-5 pt-4"
        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
      >
        <SettingsSection title="M3 Code">
          <Text className="px-4 pt-4 pb-2 text-foreground">
            {gt`Sends no usage data, error reports or diagnostics.`}
          </Text>
          <SettingsRow
            icon="doc.text"
            label={gt`Learn more`}
            onPress={() => void tryOpenExternalUrl(M3_CODE_PRIVACY_URL)}
          />
        </SettingsSection>
        {hasCloudPublicConfig() ? (
          <SettingsSection
            title="T3 Connect"
            footer={gt`T3 Tools runs T3 Connect, under its own terms and privacy policy.`}
          >
            <SettingsRow
              icon="doc.text"
              label={gt`Legal`}
              onPress={() => void tryOpenExternalUrl(T3_CONNECT_LEGAL_URL)}
            />
          </SettingsSection>
        ) : null}
      </ScreenScrollView>
    </View>
  );
}
