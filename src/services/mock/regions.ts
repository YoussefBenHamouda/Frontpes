/**
 * Governorate catalogue for the demo grid: all 24 governorates of Tunisia,
 * each with an energy profile, a main substation and 2–3 real delegations or
 * districts.
 * - Delegation centres and substation sites are real places with approximate
 *   coordinates (WGS84). Every hub, substation and generated house lot was checked
 *   against the governorate outlines in src/data (point-in-polygon), so none of
 *   them lands in the sea or in the wrong governorate. Re-check after moving a hub.
 *   Note that each hub's house lots extend up to about 0.2 km from it.
 * - The topology (which substation feeds which delegation) is illustrative.
 * Place names are proper nouns and are not translated.
 */
import type { NodeId, RegionEnergyProfile } from '@/types';

export type LngLat = readonly [number, number];

export interface DelegationSeed {
  readonly id: NodeId;
  readonly name: string;
  /** Approximate centre of the delegation or district. */
  readonly hub: LngLat;
}

export interface GovernorateSeed {
  readonly id: NodeId;
  readonly iso: string;
  readonly name: string;
  readonly profile: RegionEnergyProfile;
  /** Regional irradiance relative to the Tunis reference (1.0). */
  readonly pvYieldFactor: number;
  readonly substationName: string;
  readonly substation: LngLat;
  readonly delegations: readonly DelegationSeed[];
}

/**
 * The three governorates of the original demo come first. Their ids, order and
 * neighbourhoods are frozen because incidents, scenarios and the client account
 * point to them. New delegations are only ever appended at the end.
 */
export const GOVERNORATE_SEEDS: readonly GovernorateSeed[] = [
  {
    id: 'rg_ariana',
    iso: 'TN-12',
    name: 'Ariana',
    profile: 'urban_commercial',
    pvYieldFactor: 1,
    substationName: 'Ariana Nord',
    substation: [10.152, 36.902],
    delegations: [
      { id: 'nb_riad_el_andalous', name: 'Riad El Andalous', hub: [10.177, 36.876] },
      { id: 'nb_ennasr', name: 'Ennasr', hub: [10.163, 36.858] },
      { id: 'nb_ghazela', name: 'Ghazela', hub: [10.188, 36.896] },
    ],
  },
  {
    id: 'rg_tunis',
    iso: 'TN-11',
    name: 'Tunis',
    profile: 'urban_commercial',
    pvYieldFactor: 1,
    substationName: 'Tunis Centre',
    substation: [10.205, 36.812],
    delegations: [
      { id: 'nb_el_manar', name: 'El Manar', hub: [10.156, 36.838] },
      { id: 'nb_la_marsa', name: 'La Marsa', hub: [10.324, 36.878] },
      { id: 'nb_berges_du_lac', name: 'Les Berges du Lac', hub: [10.24, 36.838] },
    ],
  },
  {
    id: 'rg_sousse',
    iso: 'TN-51',
    name: 'Sousse',
    profile: 'urban_commercial',
    pvYieldFactor: 1,
    substationName: 'Sousse Ouest',
    substation: [10.566, 35.812],
    delegations: [
      { id: 'nb_sahloul', name: 'Sahloul', hub: [10.59, 35.836] },
      { id: 'nb_khezama', name: 'Khezama', hub: [10.612, 35.848] },
      { id: 'nb_hammam_sousse', name: 'Hammam Sousse', hub: [10.592, 35.862] },
    ],
  },
  /* ------------------------------------------------ Urban / commercial */
  {
    id: 'rg_ben_arous',
    iso: 'TN-13',
    name: 'Ben Arous',
    profile: 'urban_commercial',
    pvYieldFactor: 1,
    substationName: 'Mégrine',
    substation: [10.232, 36.762],
    delegations: [
      { id: 'nb_ezzahra', name: 'Ezzahra', hub: [10.3, 36.74] },
      { id: 'nb_hammam_lif', name: 'Hammam Lif', hub: [10.335, 36.725] },
      { id: 'nb_el_mourouj', name: 'El Mourouj', hub: [10.205, 36.735] },
    ],
  },
  {
    id: 'rg_manouba',
    iso: 'TN-14',
    name: 'Manouba',
    profile: 'urban_commercial',
    pvYieldFactor: 1,
    substationName: 'Manouba',
    substation: [10.085, 36.81],
    delegations: [
      { id: 'nb_manouba_ville', name: 'Manouba Ville', hub: [10.098, 36.808] },
      { id: 'nb_douar_hicher', name: 'Douar Hicher', hub: [10.085, 36.832] },
      { id: 'nb_oued_ellil', name: 'Oued Ellil', hub: [10.04, 36.834] },
    ],
  },
  {
    id: 'rg_nabeul',
    iso: 'TN-21',
    name: 'Nabeul',
    profile: 'urban_commercial',
    pvYieldFactor: 1.01,
    substationName: 'Grombalia',
    substation: [10.49, 36.595],
    delegations: [
      { id: 'nb_nabeul_ville', name: 'Nabeul Ville', hub: [10.72, 36.46] },
      { id: 'nb_hammamet', name: 'Hammamet', hub: [10.605, 36.412] },
      { id: 'nb_grombalia', name: 'Grombalia', hub: [10.5, 36.6] },
    ],
  },
  {
    id: 'rg_monastir',
    iso: 'TN-52',
    name: 'Monastir',
    profile: 'urban_commercial',
    pvYieldFactor: 1.02,
    substationName: 'Monastir Sud',
    substation: [10.8, 35.72],
    delegations: [
      { id: 'nb_skanes', name: 'Skanès', hub: [10.78, 35.752] },
      { id: 'nb_ksar_hellal', name: 'Ksar Hellal', hub: [10.888, 35.645] },
      { id: 'nb_jemmal', name: 'Jemmal', hub: [10.76, 35.622] },
    ],
  },
  {
    id: 'rg_sfax',
    iso: 'TN-61',
    name: 'Sfax',
    profile: 'urban_commercial',
    pvYieldFactor: 1.05,
    substationName: 'Sfax Nord',
    substation: [10.74, 34.79],
    delegations: [
      { id: 'nb_sakiet_ezzit', name: 'Sakiet Ezzit', hub: [10.765, 34.8] },
      { id: 'nb_el_ain', name: 'El Ain', hub: [10.725, 34.765] },
      { id: 'nb_thyna', name: 'Thyna', hub: [10.69, 34.685] },
    ],
  },
  /* ------------------------------------------------- Industrial / port */
  {
    id: 'rg_bizerte',
    iso: 'TN-23',
    name: 'Bizerte',
    profile: 'industrial_port',
    pvYieldFactor: 0.95,
    substationName: 'Menzel Bourguiba',
    substation: [9.8, 37.16],
    delegations: [
      { id: 'nb_zarzouna', name: 'Zarzouna', hub: [9.872, 37.252] },
      { id: 'nb_menzel_bourguiba', name: 'Menzel Bourguiba', hub: [9.79, 37.155] },
      { id: 'nb_mateur', name: 'Mateur', hub: [9.665, 37.04] },
    ],
  },
  {
    id: 'rg_gabes',
    iso: 'TN-81',
    name: 'Gabès',
    profile: 'industrial_port',
    pvYieldFactor: 1.08,
    substationName: 'Ghannouch',
    substation: [10.04, 33.93],
    delegations: [
      { id: 'nb_ghannouch', name: 'Ghannouch', hub: [10.05, 33.935] },
      { id: 'nb_gabes_ouest', name: 'Gabès Ouest', hub: [10.08, 33.88] },
      { id: 'nb_el_hamma', name: 'El Hamma', hub: [9.795, 33.89] },
    ],
  },
  {
    id: 'rg_gafsa',
    iso: 'TN-71',
    name: 'Gafsa',
    profile: 'industrial_port',
    pvYieldFactor: 1.08,
    substationName: 'Métlaoui',
    substation: [8.42, 34.33],
    delegations: [
      { id: 'nb_gafsa_ville', name: 'Gafsa Ville', hub: [8.784, 34.425] },
      { id: 'nb_metlaoui', name: 'Métlaoui', hub: [8.4, 34.32] },
      { id: 'nb_redeyef', name: 'Redeyef', hub: [8.155, 34.385] },
    ],
  },
  /* ------------------------------------------ Solar / prosumer density */
  {
    id: 'rg_tozeur',
    iso: 'TN-72',
    name: 'Tozeur',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.12,
    substationName: 'Tozeur',
    substation: [8.15, 33.93],
    delegations: [
      { id: 'nb_tozeur_ville', name: 'Tozeur Ville', hub: [8.133, 33.92] },
      { id: 'nb_nefta', name: 'Nefta', hub: [7.88, 33.875] },
      { id: 'nb_degache', name: 'Degache', hub: [8.21, 33.98] },
    ],
  },
  {
    id: 'rg_kebili',
    iso: 'TN-73',
    name: 'Kébili',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.12,
    substationName: 'Kébili',
    substation: [8.98, 33.69],
    delegations: [
      { id: 'nb_kebili_ville', name: 'Kébili Ville', hub: [8.97, 33.705] },
      { id: 'nb_douz', name: 'Douz', hub: [9.02, 33.455] },
    ],
  },
  {
    id: 'rg_tataouine',
    iso: 'TN-83',
    name: 'Tataouine',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.13,
    substationName: 'Tataouine',
    substation: [10.44, 32.95],
    delegations: [
      { id: 'nb_tataouine_ville', name: 'Tataouine Ville', hub: [10.45, 32.93] },
      { id: 'nb_ghomrassen', name: 'Ghomrassen', hub: [10.34, 33.06] },
      { id: 'nb_remada', name: 'Remada', hub: [10.4, 32.31] },
    ],
  },
  {
    id: 'rg_medenine',
    iso: 'TN-82',
    name: 'Médenine',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.1,
    substationName: 'Médenine',
    substation: [10.49, 33.37],
    delegations: [
      { id: 'nb_medenine_ville', name: 'Médenine Ville', hub: [10.505, 33.355] },
      { id: 'nb_zarzis', name: 'Zarzis', hub: [11.09, 33.5] },
      { id: 'nb_ben_gardane', name: 'Ben Gardane', hub: [11.215, 33.14] },
    ],
  },
  {
    id: 'rg_kairouan',
    iso: 'TN-41',
    name: 'Kairouan',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.05,
    substationName: 'Kairouan Sud',
    substation: [10.09, 35.65],
    delegations: [
      { id: 'nb_kairouan_ville', name: 'Kairouan Ville', hub: [10.1, 35.675] },
      { id: 'nb_haffouz', name: 'Haffouz', hub: [9.675, 35.635] },
      { id: 'nb_sbikha', name: 'Sbikha', hub: [10.02, 35.93] },
    ],
  },
  {
    id: 'rg_sidi_bouzid',
    iso: 'TN-43',
    name: 'Sidi Bouzid',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.07,
    substationName: 'Sidi Bouzid',
    substation: [9.5, 35.03],
    delegations: [
      { id: 'nb_sidi_bouzid_ville', name: 'Sidi Bouzid Ville', hub: [9.485, 35.04] },
      { id: 'nb_regueb', name: 'Regueb', hub: [9.785, 34.86] },
      { id: 'nb_meknassy', name: 'Meknassy', hub: [9.605, 34.61] },
    ],
  },
  {
    id: 'rg_kasserine',
    iso: 'TN-42',
    name: 'Kasserine',
    profile: 'solar_prosumer',
    pvYieldFactor: 1.06,
    substationName: 'Kasserine',
    substation: [8.85, 35.16],
    delegations: [
      { id: 'nb_kasserine_ville', name: 'Kasserine Ville', hub: [8.835, 35.17] },
      { id: 'nb_sbeitla', name: 'Sbeitla', hub: [9.13, 35.235] },
      { id: 'nb_feriana', name: 'Fériana', hub: [8.565, 34.95] },
    ],
  },
  /* ------------------------------------ Agricultural / residential mix */
  {
    id: 'rg_beja',
    iso: 'TN-31',
    name: 'Béja',
    profile: 'agri_residential',
    pvYieldFactor: 0.96,
    substationName: 'Béja',
    substation: [9.2, 36.71],
    delegations: [
      { id: 'nb_beja_ville', name: 'Béja Ville', hub: [9.18, 36.725] },
      { id: 'nb_medjez_el_bab', name: 'Medjez El Bab', hub: [9.61, 36.65] },
      { id: 'nb_testour', name: 'Testour', hub: [9.44, 36.55] },
    ],
  },
  {
    id: 'rg_jendouba',
    iso: 'TN-32',
    name: 'Jendouba',
    profile: 'agri_residential',
    pvYieldFactor: 0.95,
    substationName: 'Jendouba',
    substation: [8.8, 36.5],
    delegations: [
      { id: 'nb_jendouba_ville', name: 'Jendouba Ville', hub: [8.78, 36.5] },
      { id: 'nb_bou_salem', name: 'Bou Salem', hub: [9.05, 36.61] },
      { id: 'nb_ain_draham', name: 'Aïn Draham', hub: [8.69, 36.78] },
    ],
  },
  {
    id: 'rg_kef',
    iso: 'TN-33',
    name: 'Le Kef',
    profile: 'agri_residential',
    pvYieldFactor: 1,
    substationName: 'Le Kef',
    substation: [8.72, 36.16],
    delegations: [
      { id: 'nb_kef_ville', name: 'Le Kef Ville', hub: [8.705, 36.175] },
      { id: 'nb_dahmani', name: 'Dahmani', hub: [8.83, 35.945] },
      { id: 'nb_tajerouine', name: 'Tajerouine', hub: [8.555, 35.89] },
    ],
  },
  {
    id: 'rg_siliana',
    iso: 'TN-34',
    name: 'Siliana',
    profile: 'agri_residential',
    pvYieldFactor: 1.01,
    substationName: 'Siliana',
    substation: [9.38, 36.07],
    delegations: [
      { id: 'nb_siliana_ville', name: 'Siliana Ville', hub: [9.37, 36.085] },
      { id: 'nb_makthar', name: 'Makthar', hub: [9.205, 35.86] },
      { id: 'nb_gaafour', name: 'Gaâfour', hub: [9.33, 36.32] },
    ],
  },
  {
    id: 'rg_zaghouan',
    iso: 'TN-22',
    name: 'Zaghouan',
    profile: 'agri_residential',
    pvYieldFactor: 1,
    substationName: 'El Fahs',
    substation: [9.92, 36.38],
    delegations: [
      { id: 'nb_zaghouan_ville', name: 'Zaghouan Ville', hub: [10.14, 36.4] },
      { id: 'nb_el_fahs', name: 'El Fahs', hub: [9.905, 36.375] },
    ],
  },
  {
    id: 'rg_mahdia',
    iso: 'TN-53',
    name: 'Mahdia',
    profile: 'agri_residential',
    pvYieldFactor: 1.03,
    substationName: 'El Jem',
    substation: [10.72, 35.31],
    delegations: [
      { id: 'nb_mahdia_ville', name: 'Mahdia Ville', hub: [11.03, 35.5] },
      { id: 'nb_el_jem', name: 'El Jem', hub: [10.71, 35.3] },
      { id: 'nb_ksour_essef', name: 'Ksour Essef', hub: [10.99, 35.42] },
    ],
  },
];
