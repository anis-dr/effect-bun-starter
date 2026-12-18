import { AlertDialog } from "@astryxdesign/core/AlertDialog";
import { Banner } from "@astryxdesign/core/Banner";
import { Button } from "@astryxdesign/core/Button";
import { Heading } from "@astryxdesign/core/Heading";
import { List, ListItem } from "@astryxdesign/core/List";
import { Spinner } from "@astryxdesign/core/Spinner";
import { Text } from "@astryxdesign/core/Text";
import { TextInput } from "@astryxdesign/core/TextInput";
import { VStack } from "@astryxdesign/core/VStack";
import {
  type AdminResponse,
  AppointAdminRequest,
  CreateStoreRequest,
} from "@effect-bun-starter/domain";
import { useAtom, useAtomSet, useAtomValue } from "@effect/atom-react";
import { useForm } from "@tanstack/react-form";
import { Cause, Effect, Exit, Match, Option } from "effect";
import { AsyncResult, Atom } from "effect/reactivity";
import type { ReactNode } from "react";

import { focusedMessage, focusOnMount } from "#components/split-screen";
import { ApiClient } from "#lib/api-client";
import {
  fieldStatusProps,
  inputAttributes,
  submitForm,
  useFormValidation,
} from "#lib/form";
import { type Locale, m } from "#lib/i18n";

type Admin = typeof AdminResponse.Type;

/** A banner that reports an action's outcome and takes focus when it
 * appears, so keyboard and screen-reader users land on it. */
interface Notice {
  readonly status: "error" | "success";
  readonly title: string;
}

const NoticeBanner = ({ notice }: { readonly notice: Notice }) => (
  <Banner
    ref={focusOnMount}
    status={notice.status}
    tabIndex={-1}
    title={notice.title}
    xstyle={focusedMessage.target}
  />
);

const createStoreAtom = ApiClient.mutation("adminStores", "create");
const storeNoticeAtom = Atom.make(Option.none<Notice>());

/** Create a store. A taken name is the name field's error; another failure
 * or the new store is a banner that takes focus. */
export const CreateStore = ({ locale }: { readonly locale: Locale }) => {
  const create = useAtomSet(createStoreAtom, { mode: "promiseExit" });
  const [notice, setNotice] = useAtom(storeNoticeAtom);
  const { errorVisibility, validators } = useFormValidation(
    CreateStoreRequest,
    locale
  );
  const form = useForm({
    defaultValues: { name: "" },
    errorVisibility,
    validators,
    onSubmit: ({ createValidationError, formApi, schemaOutputs: [store] }) =>
      Effect.runPromise(
        Effect.promise(() => create({ payload: store })).pipe(
          Effect.map((exit) =>
            Exit.match(exit, {
              onFailure: (cause) =>
                Option.match(
                  Option.filter(
                    Cause.findErrorOption(cause),
                    (failure) => failure._tag === "StoreNameTaken"
                  ),
                  {
                    onNone: () => {
                      setNotice(
                        Option.some({
                          status: "error",
                          title: m.storeCreateFailed({}, { locale }),
                        })
                      );
                      return Option.none();
                    },
                    onSome: () =>
                      Option.some(
                        createValidationError({
                          fields: { name: m.storeNameTaken({}, { locale }) },
                        })
                      ),
                  }
                ),
              onSuccess: (created) => {
                formApi.reset();
                setNotice(
                  Option.some({
                    status: "success",
                    title: m.storeCreated({ name: created.name }, { locale }),
                  })
                );
                return Option.none();
              },
            })
          ),
          Effect.map(Option.getOrUndefined)
        )
      ),
  });

  return (
    <VStack gap={4}>
      <Heading level={2}>{m.createStore({}, { locale })}</Heading>
      {Option.getOrNull(
        Option.map(notice, (shown) => (
          <NoticeBanner key={shown.title} notice={shown} />
        ))
      )}
      <form
        aria-label={m.createStore({}, { locale })}
        method="post"
        noValidate
        onSubmit={(event) => {
          setNotice(Option.none());
          submitForm(event, () => form.handleSubmit());
        }}
      >
        <VStack align="start" gap={4}>
          <form.Field name="name">
            {(field) => (
              <TextInput
                htmlName={field.name}
                label={m.storeName({}, { locale })}
                onBlur={field.handleBlur}
                onChange={(value) => field.handleChange(value)}
                placeholder={m.searchPlaceholder({}, { locale })}
                ref={inputAttributes({
                  autocomplete: "off",
                  dir: "auto",
                  enterkeyhint: "send",
                  required: "",
                })}
                {...fieldStatusProps(field.errors)}
                value={field.value}
                width="100%"
              />
            )}
          </form.Field>
          <form.Subscribe selector={(state) => state.isSubmitting}>
            {(isSubmitting) => (
              <Button
                isLoading={isSubmitting}
                label={m.createStoreAction({}, { locale })}
                type="submit"
                variant="primary"
              />
            )}
          </form.Subscribe>
        </VStack>
      </form>
    </VStack>
  );
};

const adminsAtom = ApiClient.query("adminAdmins", "list", {
  reactivityKeys: ["admins"],
});
const appointAtom = ApiClient.mutation("adminAdmins", "appoint");

/** The email field's message for a refusal about the account it names. */
const appointRefusal = (
  locale: Locale,
  cause: Cause.Cause<{ readonly _tag: string }>
) =>
  Option.flatMap(Cause.findErrorOption(cause), (failure) =>
    Match.value(failure).pipe(
      Match.tag("AccountNotFound", () => m.appointNotFound({}, { locale })),
      Match.tag("AccountNotVerified", () =>
        m.appointNotVerified({}, { locale })
      ),
      Match.option
    )
  );
const removeAdminAtom = ApiClient.mutation("adminAdmins", "remove");
const adminsNoticeAtom = Atom.make(Option.none<Notice>());
// The admin the removal confirmation is about. It outlives the dialog's
// closing, so the dialog keeps its text while it animates out.
const removingAtom = Atom.make(Option.none<Admin>());
const isConfirmingAtom = Atom.make(false);

/** Appoint an admin by email. An email with no account is the field's
 * error; the appointed admin is a banner that takes focus. */
const AppointAdmin = ({ locale }: { readonly locale: Locale }) => {
  const appoint = useAtomSet(appointAtom, { mode: "promiseExit" });
  const setNotice = useAtomSet(adminsNoticeAtom);
  const { errorVisibility, validators } = useFormValidation(
    AppointAdminRequest,
    locale
  );
  const form = useForm({
    defaultValues: { email: "" },
    errorVisibility,
    validators,
    onSubmit: ({ createValidationError, formApi, schemaOutputs: [request] }) =>
      Effect.runPromise(
        Effect.promise(() =>
          appoint({ payload: request, reactivityKeys: ["admins"] })
        ).pipe(
          Effect.map((exit) =>
            Exit.match(exit, {
              onFailure: (cause) =>
                Option.match(appointRefusal(locale, cause), {
                  onNone: () => {
                    setNotice(
                      Option.some({
                        status: "error",
                        title: m.appointFailed({}, { locale }),
                      })
                    );
                    return Option.none();
                  },
                  onSome: (message) =>
                    Option.some(
                      createValidationError({ fields: { email: message } })
                    ),
                }),
              onSuccess: (admin) => {
                formApi.reset();
                setNotice(
                  Option.some({
                    status: "success",
                    title: m.appointed({ name: admin.name }, { locale }),
                  })
                );
                return Option.none();
              },
            })
          ),
          Effect.map(Option.getOrUndefined)
        )
      ),
  });

  return (
    <form
      aria-label={m.appointAction({}, { locale })}
      method="post"
      noValidate
      onSubmit={(event) => {
        setNotice(Option.none());
        submitForm(event, () => form.handleSubmit());
      }}
    >
      <VStack align="start" gap={4}>
        <form.Field name="email">
          {(field) => (
            <TextInput
              description={m.appointEmailHint({}, { locale })}
              htmlName={field.name}
              label={m.appointEmail({}, { locale })}
              onBlur={field.handleBlur}
              onChange={(value) => field.handleChange(value)}
              placeholder={m.emailPlaceholder({}, { locale })}
              // Someone else's address: typed left to right, never
              // autofilled with the admin's own or corrected.
              ref={inputAttributes({
                autocapitalize: "none",
                autocorrect: "off",
                autocomplete: "off",
                dir: "ltr",
                enterkeyhint: "send",
                required: "",
                spellcheck: "false",
              })}
              type="email"
              {...fieldStatusProps(field.errors)}
              value={field.value}
              width="100%"
            />
          )}
        </form.Field>
        <form.Subscribe selector={(state) => state.isSubmitting}>
          {(isSubmitting) => (
            <Button
              isLoading={isSubmitting}
              label={m.appointAction({}, { locale })}
              type="submit"
              variant="primary"
            />
          )}
        </form.Subscribe>
      </VStack>
    </form>
  );
};

/** Confirms a removal. On success it closes, and the notice banner takes
 * focus from the row's button, which leaves with the row. */
const RemoveAdminDialog = ({ locale }: { readonly locale: Locale }) => {
  const removing = useAtomValue(removingAtom);
  const [isOpen, setIsOpen] = useAtom(isConfirmingAtom);
  const [result, remove] = useAtom(removeAdminAtom, { mode: "promiseExit" });
  const setNotice = useAtomSet(adminsNoticeAtom);
  const name = Option.match(removing, {
    onNone: () => "",
    onSome: (admin) => admin.name,
  });
  const confirm = (admin: Admin) =>
    void Effect.promise(() =>
      remove({ params: { userId: admin.userId }, reactivityKeys: ["admins"] })
    ).pipe(
      Effect.map((exit) => {
        setIsOpen(false);
        setNotice(
          Option.some(
            Exit.match(exit, {
              onFailure: (): Notice => ({
                status: "error",
                title: m.removeFailed({}, { locale }),
              }),
              onSuccess: (): Notice => ({
                status: "success",
                title: m.removed({ name: admin.name }, { locale }),
              }),
            })
          )
        );
      }),
      Effect.runPromise
    );

  return (
    <AlertDialog
      actionLabel={m.removeAdminAction({}, { locale })}
      cancelLabel={m.cancel({}, { locale })}
      description={m.removeAdminDescription({}, { locale })}
      isActionLoading={result.waiting}
      isOpen={isOpen}
      onAction={() => Option.map(removing, confirm)}
      onOpenChange={setIsOpen}
      title={m.removeAdminTitle({ name }, { locale })}
    />
  );
};

const AdminRow = ({
  admin,
  locale,
}: {
  readonly admin: Admin;
  readonly locale: Locale;
}) => {
  const setRemoving = useAtomSet(removingAtom);
  const setConfirming = useAtomSet(isConfirmingAtom);
  const setNotice = useAtomSet(adminsNoticeAtom);
  return (
    <ListItem
      description={admin.email}
      endContent={
        <Button
          label={m.removeAdminLabel({ name: admin.name }, { locale })}
          onClick={() => {
            setNotice(Option.none());
            setRemoving(Option.some(admin));
            setConfirming(true);
          }}
          size="sm"
          variant="secondary"
        >
          {m.removeAdmin({}, { locale })}
        </Button>
      }
      label={admin.name}
    />
  );
};

const AdminList = ({
  admins,
  locale,
}: {
  readonly admins: ReadonlyArray<Admin>;
  readonly locale: Locale;
}) =>
  Option.match(
    Option.liftPredicate(admins, (rows) => rows.length > 0),
    {
      onNone: () => (
        <Text as="p" color="secondary">
          {m.adminsEmpty({}, { locale })}
        </Text>
      ),
      onSome: (rows) => (
        <List hasDividers>
          {rows.map((admin) => (
            <AdminRow admin={admin} locale={locale} key={admin.userId} />
          ))}
        </List>
      ),
    }
  );

/** The superadmin's section: the appointed admins, appoint by email, remove
 * with confirmation. */
export const Admins = ({ locale }: { readonly locale: Locale }) => {
  const admins = useAtomValue(adminsAtom);
  const notice = useAtomValue(adminsNoticeAtom);
  const list: ReactNode = AsyncResult.builder(admins)
    .onInitial(() => <Spinner />)
    .onFailure(() => (
      <Banner status="error" title={m.adminsUnavailable({}, { locale })} />
    ))
    .onSuccess((appointed) => <AdminList admins={appointed} locale={locale} />)
    .render();

  return (
    <VStack gap={4}>
      <VStack gap={2}>
        <Heading level={2}>{m.admins({}, { locale })}</Heading>
        <Text as="p" color="secondary" textWrap="pretty">
          {m.adminsLead({}, { locale })}
        </Text>
      </VStack>
      {Option.getOrNull(
        Option.map(notice, (shown) => (
          <NoticeBanner key={shown.title} notice={shown} />
        ))
      )}
      <AppointAdmin locale={locale} />
      {list}
      <RemoveAdminDialog locale={locale} />
    </VStack>
  );
};
