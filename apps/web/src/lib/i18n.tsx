// Tiny i18n: an English catalog plus an empty Lithuanian catalog that is ready
// for translation. Missing keys fall back to English, then to the key itself.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

type Catalog = Record<string, string>;
export type Lang = 'en' | 'lt';

const en: Catalog = {
  'brand.sub': 'Work',
  'nav.dashboard': 'Dashboard',
  'nav.events': 'Events',
  'nav.datatypes': 'Datatypes',
  'top.synced': 'synced',
  'top.offline': 'offline',
  'top.healthy': 'Instance healthy',
  'top.degraded': 'Database unavailable',
  'top.signout': 'Sign out',
  'top.menu': 'Toggle event tree',

  'auth.requestTitle': 'Sign in',
  'auth.requestLead': 'Sunseve is invite-only. Enter your email and we will send a sign-in link.',
  'auth.email': 'Email',
  'auth.sendLink': 'Send sign-in link',
  'auth.sending': 'Sending…',
  'auth.sent': 'If that address has access, a sign-in link is on its way.',
  'auth.usePassword': 'Use a password instead',
  'auth.useMagicLink': 'Use a sign-in link instead',
  'auth.password': 'Password',
  'auth.signIn': 'Sign in',
  'auth.signingIn': 'Signing in…',
  'auth.badCredentials': 'That email or password is not correct.',
  'auth.verifying': 'Signing you in…',
  'auth.verifyFailed': 'That link is invalid or expired. Request a new one.',
  'auth.backToSignIn': 'Back to sign in',
  'auth.setPasswordTitle': 'Set a password',
  'auth.setPasswordLead': 'Optional. With a password you can sign in without waiting for a link.',
  'auth.newPassword': 'New password',
  'auth.savePassword': 'Save password',
  'auth.passwordSaved': 'Password saved.',
  'auth.inviteOnly': 'Need an account? Ask an administrator for an invite.',

  'tree.search': 'Search events',
  'tree.new': 'New event',
  'tree.emptyTitle': 'No events yet',
  'tree.emptyBody': 'Create the first event to start the tree.',
  'tree.noMatch': 'No events match that search.',
  'tree.clear': 'Clear search',
  'tree.loading': 'Loading…',
  'tree.retry': 'Retry',
  'tree.count': 'nodes loaded',

  'event.attributes': 'Attributes',
  'event.fields': 'fields',
  'event.addField': 'Add field',
  'event.noFields': 'No fields yet. Add a typed field to describe this event.',
  'event.layout': 'Layout',
  'event.arrange': 'Arrange',
  'event.copyLink': 'Copy link',
  'event.archive': 'Archive',
  'event.restore': 'Restore',
  'event.delete': 'Delete',
  'event.edit': 'Edit',
  'event.save': 'Save',
  'event.cancel': 'Cancel',
  'event.clearValue': 'Clear value',
  'event.created': 'Created',
  'event.updated': 'Updated',
  'event.owner': 'Owner',
  'event.type': 'Type key',
  'event.visibility': 'Visibility',
  'event.state': 'Status',
  'event.active': 'Active',
  'event.archived': 'Archived',
  'event.private': 'Private',
  'event.public': 'Public',
  'event.id': 'Event id',
  'event.noValue': 'no value',
  'event.subEvents': 'Sub-events',
  'event.newChild': 'New sub-event',
  'event.loading': 'Loading event…',
  'event.notFound': 'That event is not visible to you, or it was deleted.',
  'event.headerSlot': 'Header',
  'event.bodySlot': 'Body',
  'event.footerSlot': 'Footer',
  'event.layoutHint': 'No layout yet. Attributes show in declaration order.',
  'event.copyDone': 'Link copied.',
  'event.copied': 'Link copied.',
  'event.readOnly': 'Only the owner can change this event.',
  'event.chooseFile': 'Choose file',
  'event.replaceFile': 'Replace file',
  'event.uploading': 'Uploading…',
  'event.uploadFailed': 'Upload failed: {message}',
  'event.fileRequired': 'Choose a file before saving.',
  'event.download': 'Download',
  'event.previewFailed': 'Could not load the file',

  'dlg.newEvent': 'New event',
  'dlg.newEventLead': 'Pick a parent. Sunseve creates the event under it.',
  'dlg.title': 'Title',
  'dlg.titleError': 'Give the event a title so it is easy to find in the tree.',
  'dlg.parent': 'Parent event',
  'dlg.parentNone': 'None — a root event',
  'dlg.create': 'Create event',

  'dlg.field': 'Add field',
  'dlg.fieldLead': 'Fields are typed. The value shows in the attribute table.',
  'dlg.fieldName': 'Field name',
  'dlg.fieldNameError': 'Name the field so people know what it means.',
  'dlg.datatype': 'Datatype',
  'dlg.initialValue': 'Initial value (optional)',
  'dlg.addField': 'Add field',
  'dlg.fieldKey': 'Field key',
  'dlg.fieldKeyHint': 'Lowercase, no spaces. Keys are stable; labels can change.',

  'dlg.layout': 'Arrange layout',
  'dlg.layoutLead': 'Choose where each field appears. Order follows the field list.',
  'dlg.slot': 'Slot',
  'dlg.slotNone': 'Not placed',
  'dlg.saveLayout': 'Save layout',

  'aside.fields': 'Fields',
  'aside.details': 'Details',
  'aside.noFields': 'No fields yet.',
  'aside.fieldCount': '{count} declared',
  'aside.invite': 'Invite by email',
  'aside.inviteBtn': 'Invite',
  'aside.inviting': 'Sending…',
  'aside.invited': 'Invite sent to {email}.',
  'aside.inviteError': 'Enter a valid email address.',
  'aside.inviteConflict': 'That person already has an account.',
  'aside.meta': 'Metadata',
  'aside.parent': 'Parent',
  'aside.children': 'Children',
  'aside.noParent': 'Root event',

  'dash.title': 'Workspace overview',
  'dash.lead': 'What this Sunseve instance holds.',
  'dash.roots': 'Root events',
  'dash.rootsSub': 'Visible to you',
  'dash.families': 'Datatype families',
  'dash.familiesSub': 'Active families',
  'dash.fields': 'Fields',
  'dash.fieldsSub': 'On the open event',
  'dash.user': 'Signed in as',
  'dash.userSub': 'Session holder',
  'dash.recent': 'Root events',
  'dash.recentSub': 'Newest first',
  'dash.version': 'Build',
  'dash.health': 'Service',
  'dash.open': 'Open workspace',
  'dash.empty': 'No root events yet.',
  'dash.loadFailed': 'Could not load the overview.',

  'dt.title': 'Datatypes',
  'dt.lead': 'Families pinned by fields. A version never changes once created.',
  'dt.key': 'Key',
  'dt.name': 'Name',
  'dt.baseKind': 'Base kind',
  'dt.versions': 'Versions',
  'dt.created': 'Created',
  'dt.retire': 'Retire',
  'dt.retired': 'Retired',
  'dt.create': 'New family',
  'dt.createTitle': 'New datatype family',
  'dt.versionTitle': 'New version',
  'dt.addVersion': 'Add version',
  'dt.loadFailed': 'Could not load datatypes.',
  'dt.definition': 'Definition (JSON)',
  'dt.definitionHint': 'Must include "baseKind" and match the family base kind.',
  'dt.constraints': 'Default constraints (JSON)',
  'dt.definitionError': 'Definition must be a JSON object with a baseKind.',
  'dt.retiredToast': 'Family retired.',

  'common.loading': 'Loading…',
  'common.error': 'Something went wrong.',
  'common.retry': 'Retry',
  'common.close': 'Close',
  'common.cancel': 'Cancel',
  'common.language': 'Language',
};

const lt: Catalog = {
  // Lithuanian catalog. Empty on purpose: untranslated keys fall back to English.
};

const catalogs: Record<Lang, Catalog> = { en, lt };

export type TranslateVars = Record<string, string | number>;

export interface I18n {
  lang: Lang;
  setLang: (lang: Lang) => void;
  t: (key: string, vars?: TranslateVars) => string;
  langs: Lang[];
}

const I18nContext = createContext<I18n | null>(null);

function translate(lang: Lang, key: string, vars?: TranslateVars): string {
  const template = catalogs[lang][key] ?? en[key] ?? key;
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (match, name: string) => (name in vars ? String(vars[name]) : match));
}

export function I18nProvider({ children }: { children: ReactNode }) {
  const [lang, setLangState] = useState<Lang>(() => {
    const stored = localStorage.getItem('sunseve.lang');
    return stored === 'lt' || stored === 'en' ? stored : 'en';
  });

  useEffect(() => {
    localStorage.setItem('sunseve.lang', lang);
    document.documentElement.lang = lang;
  }, [lang]);

  const value = useMemo<I18n>(
    () => ({
      lang,
      setLang: setLangState,
      langs: ['en', 'lt'],
      t: (key: string, vars?: TranslateVars) => translate(lang, key, vars),
    }),
    [lang],
  );

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error('useI18n must be used inside I18nProvider');
  return value;
}
