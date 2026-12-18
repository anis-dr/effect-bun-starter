import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { Text } from "@astryxdesign/core/Text";
import { VStack } from "@astryxdesign/core/VStack";
import { getRouteApi } from "@tanstack/react-router";
import { Match, Option } from "effect";

import { SiteShell } from "#components/site-shell";
import { type Locale, m } from "#lib/i18n";

import { Admins, CreateStore } from "./admin-sections";

const route = getRouteApi("/$locale/admin");

/** Signed in without an admin role: the refusal, with a way home. */
const AccessDenied = ({ locale }: { readonly locale: Locale }) => (
  <EmptyState
    actions={
      <Button
        href={`/${locale}`}
        label={m.backHome({}, { locale })}
        variant="primary"
      />
    }
    description={m.accessDeniedDescription({}, { locale })}
    headingLevel={1}
    title={m.accessDenied({}, { locale })}
  />
);

export const AdminPage = () => {
  const { locale } = route.useRouteContext();
  const { role } = route.useLoaderData();
  return (
    <SiteShell locale={locale}>
      {Match.value(role).pipe(
        Match.when("member", () => <AccessDenied locale={locale} />),
        Match.orElse((staff) => (
          <VStack gap={10} maxWidth="40rem">
            <VStack gap={2}>
              <Heading level={1}>{m.admin({}, { locale })}</Heading>
              <Text as="p" color="secondary" textWrap="pretty">
                {m.adminLead({}, { locale })}
              </Text>
            </VStack>
            <CreateStore locale={locale} />
            {Option.getOrNull(
              Option.liftPredicate(
                <Admins locale={locale} />,
                () => staff === "superadmin"
              )
            )}
          </VStack>
        ))
      )}
    </SiteShell>
  );
};
