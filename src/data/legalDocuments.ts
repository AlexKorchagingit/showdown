export type LegalDocId = 'personal-data' | 'mailing' | 'local-storage';

export type ClubLegalDocument = {
  id: string;
  title: string;
  updatedAt?: string;
} & (
  | {
      kind: 'images';
      slug: string;
      pages: number;
    }
  | {
      kind: 'file';
      file: string;
    }
);

/** Image-based papers in About → Legal (`public/legal/<slug>-N.png`). */
export const CLUB_LEGAL_DOCUMENTS: ClubLegalDocument[] = [
  {
    id: 'privacy-policy',
    kind: 'images',
    title: 'Политика в отношении обработки персональных данных',
    slug: 'privacy_policy',
    pages: 6,
  },
  {
    id: 'local-storage-policy',
    kind: 'images',
    title: 'Политика в отношении использования технологий локального хранения данных',
    slug: 'local_storage_policy',
    pages: 2,
  },
  {
    id: 'confidentiality-policy',
    kind: 'images',
    title: 'Политика конфиденциальности',
    slug: 'confidentiality_policy',
    pages: 3,
  },
  {
    id: 'public-offer',
    kind: 'images',
    title: 'Публичный договор (договор-оферта) на оказание услуг',
    slug: 'public_offer',
    pages: 14,
  },
  {
    id: 'offer-addendum',
    kind: 'images',
    title: 'Дополнительное соглашение к публичному договору',
    slug: 'offer_addendum',
    pages: 1,
  },
  {
    id: 'pd-consent',
    kind: 'images',
    title: 'Согласие на обработку персональных данных',
    slug: 'pd_consent',
    pages: 1,
  },
  {
    id: 'pd-distribution',
    kind: 'images',
    title: 'Согласие на распространение персональных данных',
    slug: 'pd_distribution_consent',
    pages: 1,
  },
  {
    id: 'marketing-consent',
    kind: 'images',
    title: 'Согласие на получение рекламных и информационных рассылок',
    slug: 'marketing_consent',
    pages: 1,
  },
  {
    id: 'club-rules',
    kind: 'images',
    title: 'Правила посещения клуба',
    slug: 'club_rules',
    pages: 2,
  },
  {
    id: 'poker-tda-ru',
    kind: 'file',
    title: 'Poker TDA 2026 Rules RU for SHOWDOWN',
    file: '/legal/Poker_TDA_2026_rules_RU_4_SHOWDOWN.docx',
    updatedAt: '29.11.2026',
  },
  {
    id: 'poker-tda-en',
    kind: 'file',
    title: '2026 Poker TDA Rules DOCX Longform Vers 1.1 final',
    file: '/legal/2026 Poker TDA Rules DOCX Longform Vers 1.1 final.docx',
  },
  {
    id: 'requisites',
    kind: 'images',
    title: 'Реквизиты и контакты',
    slug: 'requisites',
    pages: 1,
  },
];

export function clubLegalById(id: string): ClubLegalDocument | undefined {
  return CLUB_LEGAL_DOCUMENTS.find((document) => document.id === id);
}

export function clubLegalPageFiles(document: ClubLegalDocument): string[] {
  if (document.kind !== 'images') return [];
  return Array.from({ length: document.pages }, (_, index) => `/legal/${document.slug}-${index + 1}.png`);
}

/** Clickable phrases on the registration consent gateway. */
export interface ConsentLink {
  id: LegalDocId;
  phrase: string;
  clubDocId: string;
}

export const CONSENT_DOCUMENTS: ConsentLink[] = [
  {
    id: 'personal-data',
    phrase: 'обработку персональных данных',
    clubDocId: 'pd-consent',
  },
  {
    id: 'mailing',
    phrase: 'получение информационных рассылок',
    clubDocId: 'marketing-consent',
  },
  {
    id: 'local-storage',
    phrase: 'локального хранилища',
    clubDocId: 'local-storage-policy',
  },
];

export function consentClubDocument(link: ConsentLink): ClubLegalDocument {
  return clubLegalById(link.clubDocId) ?? CLUB_LEGAL_DOCUMENTS[0];
}
