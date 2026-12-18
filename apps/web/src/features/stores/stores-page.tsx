import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { EmptyState } from "@astryxdesign/core/EmptyState";
import { Heading } from "@astryxdesign/core/Heading";
import { HStack } from "@astryxdesign/core/HStack";
import { List, ListItem } from "@astryxdesign/core/List";
import { StackItem } from "@astryxdesign/core/Stack";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VisuallyHidden } from "@astryxdesign/core/VisuallyHidden";
import { VStack } from "@astryxdesign/core/VStack";
import type { StoresResponse } from "@effect-bun-starter/domain";
import { useAtom } from "@effect/atom-react";
import { getRouteApi } from "@tanstack/react-router";
import { Array as Arr, Effect, Match, Option } from "effect";
import { Atom } from "effect/reactivity";
import { Search } from "lucide-react";

import { SiteShell } from "#components/site-shell";
import { inputAttributes } from "#lib/form";
import { type Locale, m } from "#lib/i18n";

import { storeCount } from "./store-count";
import { storeSearch } from "./store-search";

const route = getRouteApi("/$locale/");

/** The outcome of the confirmation link that brought the visitor here. */
const VerificationOutcome = ({ locale }: { readonly locale: Locale }) => {
  const search = route.useSearch();
  return Option.getOrNull(
    Option.map(Option.fromUndefinedOr(search.verified), () =>
      Option.match(Option.fromUndefinedOr(search.error), {
        onNone: () => (
          <Banner status="success" title={m.emailVerified({}, { locale })} />
        ),
        onSome: () => (
          <Banner
            description={m.emailVerifyFailedDescription({}, { locale })}
            endContent={
              <Button
                href={`/${locale}/account`}
                label={m.account({}, { locale })}
                variant="secondary"
              />
            }
            status="error"
            title={m.emailVerifyFailed({}, { locale })}
          />
        ),
      })
    )
  );
};

/** What is typed, seeded per shown search: back or forward to another search
 * shows its text, and the box stays mounted, so focus stays in it. */
const draftAtom = Atom.family((query: string) => Atom.make(query));

/** A plain GET form, so it searches before hydration too; after it, the
 * router navigates in place and focus stays in the box. */
const SearchBox = ({
  locale,
  query,
}: {
  readonly locale: Locale;
  readonly query: Option.Option<string>;
}) => {
  const navigate = route.useNavigate();
  const seed = Option.getOrElse(query, () => "");
  const [draft, setDraft] = useAtom(draftAtom(seed));
  // Blank searches list everything, with no `?q=`.
  const search = Option.match(storeSearch(draft), {
    onNone: () => ({}),
    onSome: (q) => ({ q }),
  });
  return (
    <search>
      <form
        action={`/${locale}`}
        method="get"
        onSubmit={(event) => {
          event.preventDefault();
          // The search left behind goes back to its own text, for a later
          // back navigation.
          const resetDraft = Effect.sync(() => {
            setDraft(seed);
          });
          void Effect.runPromise(
            Effect.promise(() => navigate({ search })).pipe(
              Effect.andThen(resetDraft)
            )
          );
        }}
      >
        <HStack align="end" gap={2}>
          <StackItem size="fill">
            <TextInput
              htmlName="q"
              label={m.searchLabel({}, { locale })}
              onChange={setDraft}
              placeholder={m.searchPlaceholder({}, { locale })}
              ref={inputAttributes({
                autocapitalize: "none",
                autocomplete: "off",
                autocorrect: "off",
                dir: "auto",
                enterkeyhint: "search",
                spellcheck: "false",
              })}
              value={draft}
              width="100%"
            />
          </StackItem>
          <Button
            icon={<Search aria-hidden size="1em" />}
            label={m.searchAction({}, { locale })}
            type="submit"
            variant="primary"
          />
        </HStack>
      </form>
    </search>
  );
};

const StoreList = ({
  locale,
  query,
  stores,
}: {
  readonly locale: Locale;
  readonly query: Option.Option<string>;
  readonly stores: typeof StoresResponse.Type;
}) =>
  Option.match(
    Arr.match(stores, { onEmpty: Option.none, onNonEmpty: Option.some }),
    {
      onNone: () =>
        Option.match(query, {
          onNone: () => (
            <EmptyState
              description={m.storesEmptyDescription({}, { locale })}
              title={m.storesEmptyTitle({}, { locale })}
            />
          ),
          onSome: (q) => (
            <EmptyState
              actions={
                <Button
                  href={`/${locale}`}
                  label={m.clearSearch({}, { locale })}
                  variant="secondary"
                />
              }
              description={m.storesNoMatchDescription({}, { locale })}
              title={m.storesNoMatchTitle({ q }, { locale })}
            />
          ),
        }),
      onSome: (found) => (
        <List
          hasDividers
          header={
            <Heading level={2}>
              {Option.match(query, {
                onNone: () => m.allStores({}, { locale }),
                onSome: (q) => m.storesMatching({ q }, { locale }),
              })}
            </Heading>
          }
        >
          {found.map((store) => (
            <ListItem key={store.id} label={store.name} />
          ))}
        </List>
      ),
    }
  );

export const Home = () => {
  const { locale } = route.useRouteContext();
  const { q } = route.useSearch();
  const stores = route.useLoaderData();
  const query = Option.fromUndefinedOr(q);
  // A search swaps the list in place while focus stays in the box, so this
  // region, mounted with the page, announces the new count.
  const found = Match.value(stores).pipe(
    Match.when({ status: "ok" }, ({ stores: listed }) =>
      storeCount(locale, listed.length, query)
    ),
    Match.orElse(() => "")
  );

  return (
    <SiteShell locale={locale}>
      <VStack gap={6} maxWidth="45rem">
        <VStack gap={2}>
          <Heading level={1} textWrap="balance">
            {m.homeHeading({}, { locale })}
          </Heading>
          <Text as="p" color="secondary" textWrap="pretty">
            {m.homeLead({}, { locale })}
          </Text>
        </VStack>
        <VerificationOutcome locale={locale} />
        <SearchBox locale={locale} query={query} />
        <VisuallyHidden aria-atomic="true" aria-live="polite" as="div">
          {found}
        </VisuallyHidden>
        {Match.value(stores).pipe(
          Match.when({ status: "ok" }, ({ stores: listed }) => (
            <StoreList locale={locale} query={query} stores={listed} />
          )),
          Match.orElse(() => (
            <Banner
              status="error"
              title={m.storesUnavailable({}, { locale })}
            />
          ))
        )}
      </VStack>
    </SiteShell>
  );
};
