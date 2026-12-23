import "dotenv/config";
import argon2 from "argon2";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { randomInt } from "node:crypto";
import { createInterface } from "node:readline/promises";
import { prisma } from "./config/prisma.js";
import { createRegistration, approveRegistration } from "./services/registrationService.js";
import { activateInstitution } from "./services/institutionService.js";
import { createAgency } from "./services/agencyService.js";
import { createAgent } from "./services/agentService.js";
import { createProduct } from "./services/productService.js";
import { createSaver } from "./services/saverService.js";
import { createAccount } from "./services/accountService.js";
import { createDeposit } from "./services/depositService.js";
import { createWithdrawal } from "./services/withdrawalService.js";

const EXPECTED_DATABASE = "kollekt_db";
const LOCAL_HOSTS = ["localhost", "127.0.0.1", "::1"];
const ACCOUNTS_FILE = "C:/Users/ElonMusk/Documents/KOLLEKT/comptes_test.txt";

type Person = [firstName: string, lastName: string];

const RESPONSIBLES: Person[] = [
  ["AKAKPO", "Mireille"],
  ["TCHALLA", "Komlan"],
  ["AMOUZOU", "Grâce"],
];

const AGENTS: Person[] = [
  ["AGBE", "Koffi"], ["AMA", "Pélagie"], ["MENSAH", "Edem"], ["ADJOVI", "Kodjo"], ["KOUASSI", "Afi"],
  ["KPODAR", "Mawuli"], ["BOKO", "Sena"], ["TETTEH", "Elom"], ["GNASSINGBE", "Akou"], ["DOGBA", "Yao"],
  ["HOUNKPATI", "Doris"], ["AZIABOU", "Kossi"], ["LAWSON", "Sylvie"], ["ABRA", "Komlan"], ["ATTIOGBE", "Reine"],
];

const SAVERS: Person[] = [
  ["AMA", "Pélagie"], ["AGBE", "Koffi"], ["AKAKPO", "Mireille"], ["TCHALLA", "Komlan"], ["MENSAH", "Edem"],
  ["AMOUZOU", "Grâce"], ["ADJOVI", "Kodjo"], ["KOUASSI", "Afi"], ["KPODAR", "Mawuli"], ["BOKO", "Sena"],
  ["TETTEH", "Elom"], ["GNASSINGBE", "Akou"], ["DOGBA", "Yao"], ["HOUNKPATI", "Doris"], ["AZIABOU", "Kossi"],
  ["LAWSON", "Sylvie"], ["ABRA", "Komlan"], ["ATTIOGBE", "Reine"], ["AKLASSANE", "Ablavi"], ["BALOUKI", "Tchaa"],
  ["COMBE", "Adjo"], ["DAGBE", "Messan"], ["EGBEDE", "Kossi"], ["FIAWOO", "Essi"], ["GBOGBO", "Komlan"],
  ["HOUNSOU", "Akou"], ["ISSIFOU", "Ramatou"], ["JOHNSON", "Kafui"], ["KOFFI", "Yawa"], ["LARE", "Nassirou"],
];

const CITIES = ["Lomé", "Tsévié", "Kpalimé", "Atakpamé", "Aného"];

type InstitutionConfig = {
  slug: string;
  name: string;
  prefix: string;
  institutionEmail: string;
  responsibleEmail: string;
  city: string;
  address: string;
  agencies: Array<{ code: string; name: string; city: string }>;
  products: Array<{
    code: string;
    name: string;
    category: "DAILY" | "WEEKLY" | "MONTHLY" | "FREE";
    frequency: "DAILY" | "WEEKLY" | "MONTHLY" | "FLEXIBLE";
    minAmount?: number;
    maxAmount?: number;
    description: string;
  }>;
};

const INSTITUTIONS: InstitutionConfig[] = [
  {
    slug: "kpessi-finance",
    name: "Kpéssi Finance",
    prefix: "KPF",
    institutionEmail: "contact@kpessi-demo.invalid",
    responsibleEmail: "direction@kpessi-demo.invalid",
    city: "Lomé",
    address: "Avenue de la Libération, Lomé",
    agencies: [
      { code: "KPF-AGC", name: "Agence Centre", city: "Lomé" },
      { code: "KPF-AGK", name: "Agence Tokoin", city: "Lomé" },
      { code: "KPF-AGA", name: "Agence Adidogomé", city: "Lomé" },
    ],
    products: [
      { code: "KPF-EPQ", name: "Épargne quotidienne", category: "DAILY", frequency: "DAILY", minAmount: 500, maxAmount: 100000, description: "Épargne de proximité collectée chaque jour." },
      { code: "KPF-EPH", name: "Épargne hebdomadaire", category: "WEEKLY", frequency: "WEEKLY", minAmount: 1000, maxAmount: 300000, description: "Versement hebdomadaire adapté aux commerçants." },
      { code: "KPF-EPL", name: "Épargne libre", category: "FREE", frequency: "FLEXIBLE", minAmount: 500, description: "Épargne sans périodicité imposée." },
      { code: "KPF-EPP", name: "Épargne projet", category: "MONTHLY", frequency: "MONTHLY", minAmount: 5000, maxAmount: 1000000, description: "Épargne dédiée aux projets de vie." },
    ],
  },
  {
    slug: "avenir-solidaire",
    name: "Avenir Solidaire",
    prefix: "AVS",
    institutionEmail: "contact@avenir-demo.invalid",
    responsibleEmail: "direction@avenir-demo.invalid",
    city: "Tsévié",
    address: "Quartier administatif, Tsévié",
    agencies: [
      { code: "AVS-AGC", name: "Agence Centrale", city: "Tsévié" },
      { code: "AVS-AGN", name: "Agence Notsè", city: "Notsè" },
      { code: "AVS-AGT", name: "Agence Tabligbo", city: "Tabligbo" },
    ],
    products: [
      { code: "AVS-EPQ", name: "Épargne quotidienne", category: "DAILY", frequency: "DAILY", minAmount: 500, maxAmount: 150000, description: "Collecte quotidienne de proximité." },
      { code: "AVS-EPM", name: "Épargne mensuelle", category: "MONTHLY", frequency: "MONTHLY", minAmount: 2000, maxAmount: 500000, description: "Épargne mensuelle pour les salariés." },
      { code: "AVS-EPJ", name: "Épargne jeunesse", category: "FREE", frequency: "FLEXIBLE", minAmount: 500, description: "Épargne libre pour les jeunes." },
    ],
  },
  {
    slug: "sika-proximite",
    name: "Sika Proximité",
    prefix: "SKP",
    institutionEmail: "contact@sika-demo.invalid",
    responsibleEmail: "direction@sika-demo.invalid",
    city: "Kpalimé",
    address: "Marché central, Kpalimé",
    agencies: [
      { code: "SKP-AGC", name: "Agence Kpalimé Centre", city: "Kpalimé" },
      { code: "SKP-AGA", name: "Agence Atakpamé", city: "Atakpamé" },
      { code: "SKP-AGN", name: "Agence Aného", city: "Aného" },
    ],
    products: [
      { code: "SKP-EPH", name: "Épargne hebdomadaire", category: "WEEKLY", frequency: "WEEKLY", minAmount: 1000, maxAmount: 250000, description: "Épargne hebdomadaire des groupes de femmes." },
      { code: "SKP-EPC", name: "Épargne commerçant", category: "DAILY", frequency: "DAILY", minAmount: 500, maxAmount: 200000, description: "Adaptée aux commerçants de marché." },
      { code: "SKP-EPL", name: "Épargne libre", category: "FREE", frequency: "FLEXIBLE", minAmount: 500, description: "Versements libres sans engagement." },
      { code: "SKP-EPP", name: "Épargne projet", category: "MONTHLY", frequency: "MONTHLY", minAmount: 5000, maxAmount: 800000, description: "Préparation d'un projet familial." },
    ],
  },
];

type AccountsSection = {
  institution: { name: string; slug: string; email: string; city: string; status: string; created: boolean };
  responsible: { email: string; password: string | null; created: boolean };
  agencies: Array<{ name: string; code: string; city: string; created: boolean }>;
  agents: Array<{ name: string; matricule: string; email: string; agency: string; password: string | null; created: boolean }>;
  savers: Array<{
    name: string;
    clientCode: string;
    phone: string;
    password: string | null;
    created: boolean;
    accounts: Array<{ accountNumber: string; product: string }>;
  }>;
};

type Tally = {
  institutions: { created: number; reused: number };
  responsibles: { created: number; reused: number };
  agencies: { created: number; reused: number };
  agents: { created: number; reused: number };
  products: { created: number; reused: number };
  savers: { created: number; reused: number };
  accounts: { created: number; reused: number };
  deposits: { created: number; reused: number };
  withdrawals: { created: number; reused: number };
};

const tally: Tally = {
  institutions: { created: 0, reused: 0 },
  responsibles: { created: 0, reused: 0 },
  agencies: { created: 0, reused: 0 },
  agents: { created: 0, reused: 0 },
  products: { created: 0, reused: 0 },
  savers: { created: 0, reused: 0 },
  accounts: { created: 0, reused: 0 },
  deposits: { created: 0, reused: 0 },
  withdrawals: { created: 0, reused: 0 },
};

function increment(target: { created: number; reused: number }, key: "created" | "reused") {
  target[key] += 1;
}

function generatePassword(length = 16): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";
  const symbols = "-_.!@#";
  const chars: string[] = [];
  for (let index = 0; index < length - 2; index += 1) chars.push(alphabet[randomInt(alphabet.length)]);
  chars.push(String(randomInt(10)), symbols[randomInt(symbols.length)]);
  for (let index = chars.length - 1; index > 0; index -= 1) {
    const swap = randomInt(index + 1);
    [chars[index], chars[swap]] = [chars[swap], chars[index]];
  }
  return chars.join("");
}

let phoneSequence = 100000;
function demoPhone(): string {
  phoneSequence += 1;
  return `+22890${String(phoneSequence).padStart(6, "0")}`;
}

function fullName(person: Person): string {
  return `${person[0]} ${person[1]}`;
}

async function requireLocalDatabase() {
  const raw = process.env.DATABASE_URL;
  if (!raw) throw new Error("DATABASE_URL est absent.");
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error("DATABASE_URL n'est pas une URL valide.");
  }
  const host = parsed.hostname;
  const database = parsed.pathname.replace(/^\//, "");
  if (!LOCAL_HOSTS.includes(host)) {
    throw new Error(`Refus : hote PostgreSQL non local (${host}).`);
  }
  if (database !== EXPECTED_DATABASE) {
    throw new Error(`Refus : base ciblee inattendue (${database}).`);
  }

  const rows = await prisma.$queryRaw<Array<{ database: string; host: string | null; port: number | null }>>`
    SELECT current_database() AS database,
           host(inet_server_addr()) AS host,
           inet_server_port() AS port
  `;
  const actual = rows[0];
  if (!actual || actual.database !== EXPECTED_DATABASE) {
    throw new Error(`Refus : la connexion reelle ne cible pas ${EXPECTED_DATABASE}.`);
  }
  if (actual.host !== null && !LOCAL_HOSTS.includes(actual.host)) {
    throw new Error(`Refus : la connexion reelle cible un hote non local (${actual.host}).`);
  }
  return { configuredHost: host, resolvedHost: actual.host ?? "socket local", database: actual.database, port: actual.port };
}

async function confirm(target: { database: string; resolvedHost: string }) {
  if (process.argv.includes("--yes")) return true;
  if (!process.stdin.isTTY) {
    throw new Error("Confirmation requise : relancez avec --yes ou dans un terminal interactif.");
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await rl.question(`Confirmer le peuplement de ${target.database} sur ${target.resolvedHost} ? Tapez OUI : `);
  rl.close();
  return answer.trim().toUpperCase() === "OUI";
}

async function findOrCreateInstitution(config: InstitutionConfig, adminUserId: string) {
  const existing = await prisma.institution.findFirst({
    where: { OR: [{ slug: config.slug }, { email: config.institutionEmail }] },
  });
  if (existing) {
    let institution = existing;
    if (institution.status !== "ACTIVE") {
      await activateInstitution(institution.id, adminUserId);
      institution = await prisma.institution.findUniqueOrThrow({ where: { id: institution.id } });
    }
    increment(tally.institutions, "reused");
    return { institution, created: false };
  }

  const pending = await prisma.demandeInscription.findFirst({
    where: { emailContact: config.institutionEmail },
    orderBy: { createdAt: "desc" },
  });
  let registration = pending;
  if (registration && registration.statut === "REJECTED") {
    throw new Error(`La demande ${config.institutionEmail} a ete rejetee : identite de demonstration a verifier.`);
  }
  if (!registration) {
    registration = await createRegistration({
      institutionName: config.name,
      institutionAcronym: config.prefix,
      address: config.address,
      city: config.city,
      country: "Togo",
      email: config.institutionEmail,
      phone: demoPhone(),
      responsibleFirstName: "Direction",
      responsibleLastName: config.name,
      position: "Responsable IMF",
      message: "Institution de demonstration KOLLEKT (developpement local).",
    });
  }
  if (registration.statut === "PENDING") {
    await approveRegistration(registration.id, adminUserId);
  }
  const institution = await prisma.institution.findUnique({ where: { email: config.institutionEmail } });
  if (!institution) throw new Error(`Institution introuvable apres approbation : ${config.slug}`);
  increment(tally.institutions, "created");
  return { institution, created: true };
}

async function findOrCreateResponsible(config: InstitutionConfig, institutionId: string, person: Person) {
  const role = await prisma.role.upsert({
    where: { institutionId_code: { institutionId, code: "RESPONSABLE_IMF" } },
    update: {},
    create: {
      institutionId,
      code: "RESPONSABLE_IMF",
      name: "Responsable IMF",
      description: "Responsable des operations de son institution",
    },
  });
  const existing = await prisma.user.findUnique({ where: { email: config.responsibleEmail } });
  if (existing) {
    const membership = await prisma.institutionUser.findUnique({
      where: { userId_institutionId: { userId: existing.id, institutionId } },
    });
    if (!membership) {
      await prisma.institutionUser.create({ data: { userId: existing.id, institutionId, roleId: role.id } });
    }
    increment(tally.responsibles, "reused");
    return { id: existing.id, email: existing.email, password: null as string | null, created: false };
  }

  const password = generatePassword();
  const user = await prisma.user.create({
    data: {
      email: config.responsibleEmail,
      passwordHash: await argon2.hash(password, { type: argon2.argon2id }),
      firstName: person[0],
      lastName: person[1],
      phone: demoPhone(),
      status: "ACTIVE",
      mustChangePassword: false,
    },
    select: { id: true, email: true },
  });
  await prisma.institutionUser.create({ data: { userId: user.id, institutionId, roleId: role.id } });
  increment(tally.responsibles, "created");
  return { id: user.id, email: user.email, password, created: true };
}

function operationKey(...parts: string[]): string {
  return `demo-${parts.join("-")}`.toLowerCase();
}

async function populateInstitution(config: InstitutionConfig, adminUserId: string, responsibleIndex: number) {
  const { institution, created } = await findOrCreateInstitution(config, adminUserId);
  const responsiblePerson = RESPONSIBLES[responsibleIndex];
  const responsible = await findOrCreateResponsible(config, institution.id, responsiblePerson);

  const section: AccountsSection = {
    institution: {
      name: institution.name,
      slug: institution.slug,
      email: institution.email,
      city: institution.city ?? config.city,
      status: institution.status,
      created,
    },
    responsible,
    agencies: [],
    agents: [],
    savers: [],
  };

  // Agences
  const agencies = [];
  for (const agencyConfig of config.agencies) {
    let agency = await prisma.agence.findFirst({ where: { institutionId: institution.id, code: agencyConfig.code } });
    let agencyCreated = false;
    if (!agency) {
      agency = await createAgency(institution.id, {
        name: agencyConfig.name,
        code: agencyConfig.code,
        city: agencyConfig.city,
        address: `Quartier administratif, ${agencyConfig.city}`,
        phone: demoPhone(),
      }, responsible.id);
      agencyCreated = true;
      increment(tally.agencies, "created");
    } else {
      increment(tally.agencies, "reused");
    }
    agencies.push(agency);
    section.agencies.push({ name: agency.name, code: agency.code, city: agency.city ?? agencyConfig.city, created: agencyCreated });
  }

  // Agents collecteurs
  const agents = [];
  for (let index = 0; index < 5; index += 1) {
    const person = AGENTS[responsibleIndex * 5 + index];
    const matricule = `${config.prefix}-AGT-${String(index + 1).padStart(3, "0")}`;
    const email = `${config.prefix.toLowerCase()}.agent${String(index + 1).padStart(2, "0")}@agent.kollekt.invalid`;
    const agency = agencies[index % agencies.length];
    let agentRecord = await prisma.agent.findFirst({
      where: { institutionId: institution.id, matricule },
      include: { user: { select: { id: true, email: true } }, agence: { select: { name: true } } },
    });
    let password: string | null = null;
    let agentCreated = false;
    if (!agentRecord) {
      const result = await createAgent(institution.id, {
        firstName: person[0],
        lastName: person[1],
        phone: demoPhone(),
        matricule,
        agenceId: agency.id,
        email,
        address: `Quartier administratif, ${agency.city ?? config.city}`,
      }, responsible.id);
      agentRecord = { ...result.agent, user: result.agent.user, agence: result.agent.agence };
      password = result.temporaryPassword;
      agentCreated = true;
      increment(tally.agents, "created");
    } else {
      increment(tally.agents, "reused");
    }
    agents.push({ id: agentRecord.id, userId: agentRecord.userId, user: agentRecord.user });
    section.agents.push({
      name: fullName(person),
      matricule,
      email: agentRecord.user.email,
      agency: agentRecord.agence?.name ?? agency.name,
      password,
      created: agentCreated,
    });
  }

  // Produits d'epargne
  const products = [];
  for (const productConfig of config.products) {
    let product = await prisma.produitEpargne.findFirst({ where: { institutionId: institution.id, code: productConfig.code } });
    if (!product) {
      product = await createProduct(institution.id, productConfig, responsible.id);
      increment(tally.products, "created");
    } else {
      increment(tally.products, "reused");
    }
    products.push(product);
  }

  // Epargnants
  const savers = [];
  for (let index = 0; index < 10; index += 1) {
    const person = SAVERS[responsibleIndex * 10 + index];
    const phone = `+2289${responsibleIndex + 1}${String(index + 1).padStart(6, "0")}`;
    const city = CITIES[(responsibleIndex + index) % CITIES.length];
    const existing = await prisma.epargnant.findFirst({
      where: { institutionId: institution.id, phone },
      select: { id: true, clientCode: true, phone: true, firstName: true, lastName: true, userId: true },
    });
    let saverRecord;
    let password: string | null = null;
    let saverCreated = false;
    if (existing) {
      saverRecord = existing;
      increment(tally.savers, "reused");
    } else {
      const result = await createSaver(institution.id, {
        firstName: person[0],
        lastName: person[1],
        phone,
        city,
        address: `Quartier ${["Bè", "Tokoin", "Adidogomé", "Kanyikopé", "Agoè"][index % 5]}, ${city}`,
      }, responsible.id);
      saverRecord = result.saver;
      password = result.credentials.temporaryPassword;
      saverCreated = true;
      increment(tally.savers, "created");
    }
    savers.push(saverRecord);
    section.savers.push({
      name: `${saverRecord.firstName} ${saverRecord.lastName}`,
      clientCode: saverRecord.clientCode,
      phone: saverRecord.phone,
      password,
      created: saverCreated,
      accounts: [],
    });
  }

  // Comptes d'epargne
  const accounts: Array<{ id: string; accountNumber: string; epargnantId: string; produitId: string; produitName: string; saverIndex: number }> = [];
  for (let saverIndex = 0; saverIndex < savers.length; saverIndex += 1) {
    const saver = savers[saverIndex];
    const productCount = saverIndex % 2 === 0 ? 2 : 1;
    for (let productIndex = 0; productIndex < productCount; productIndex += 1) {
      const product = products[(saverIndex + productIndex) % products.length];
      const existing = await prisma.compteEpargne.findFirst({
        where: { institutionId: institution.id, epargnantId: saver.id, produitId: product.id },
      });
      const account = existing ?? await createAccount(institution.id, {
        epargnantId: saver.id,
        produitId: product.id,
      }, responsible.id);
      increment(tally.accounts, existing ? "reused" : "created");
      accounts.push({
        id: account.id,
        accountNumber: account.accountNumber,
        epargnantId: saver.id,
        produitId: product.id,
        produitName: product.name,
        saverIndex,
      });
      section.savers[saverIndex].accounts.push({ accountNumber: account.accountNumber, product: product.name });
    }
  }

  // Operations financieres (sequentielles, idempotentes)
  for (let accountIndex = 0; accountIndex < accounts.length; accountIndex += 1) {
    const account = accounts[accountIndex];
    const product = products.find((item) => item.id === account.produitId);
    const agent = agents[accountIndex % agents.length];
    const minimum = product?.minAmount ? Number(product.minAmount) : 500;
    const maximum = product?.maxAmount ? Number(product.maxAmount) : 200000;
    const depositAmounts = [minimum, Math.min(minimum * 2, maximum), Math.min(minimum + 500, maximum)]
      .filter((amount, index, all) => amount > 0 && all.indexOf(amount) === index);

    for (let depositIndex = 0; depositIndex < depositAmounts.length; depositIndex += 1) {
      const key = operationKey(config.slug, account.accountNumber, "dep", String(depositIndex + 1).padStart(3, "0"));
      const result = await createDeposit(institution.id, agent.userId, {
        accountId: account.id,
        amount: depositAmounts[depositIndex],
        idempotencyKey: key,
      });
      increment(tally.deposits, result.idempotent ? "reused" : "created");
    }

    if (accountIndex % 3 === 0) {
      const current = await prisma.compteEpargne.findUnique({ where: { id: account.id }, select: { balance: true } });
      const balance = current ? Number(current.balance) : 0;
      const withdrawalAmount = 500;
      if (balance >= withdrawalAmount) {
        const key = operationKey(config.slug, account.accountNumber, "ret", "001");
        const result = await createWithdrawal(institution.id, agent.userId, {
          accountId: account.id,
          amount: withdrawalAmount,
          idempotencyKey: key,
        });
        increment(tally.withdrawals, result.idempotent ? "reused" : "created");
      }
    }
  }

  return section;
}

function renderSection(section: AccountsSection): string {
  const lines: string[] = [];
  lines.push(`=== ${section.institution.name} ===`);
  lines.push(`Slug : ${section.institution.slug}`);
  lines.push(`E-mail institution : ${section.institution.email}`);
  lines.push(`Ville : ${section.institution.city} · Statut : ${section.institution.status} · ${section.institution.created ? "NOUVELLE INSTITUTION" : "INSTITUTION EXISTANTE"}`);
  lines.push(`Responsable IMF : ${section.responsible.email} · ${section.responsible.created && section.responsible.password ? `MOT DE PASSE : ${section.responsible.password} (NOUVEAU)` : "compte existant, mot de passe non reaffiche"}`);
  lines.push("Agences :");
  for (const agency of section.agencies) {
    lines.push(`  - ${agency.name} (${agency.code}) · ${agency.city}${agency.created ? " · NOUVELLE" : " · existante"}`);
  }
  lines.push("Agents collecteurs :");
  for (const agent of section.agents) {
    lines.push(`  - ${agent.name} · ${agent.email} · matricule ${agent.matricule} · ${agent.agency}${agent.created && agent.password ? ` · MOT DE PASSE : ${agent.password} (NOUVEAU)` : " · compte existant, mot de passe non reaffiche"}`);
  }
  lines.push("Epargnants :");
  for (const saver of section.savers) {
    lines.push(`  - ${saver.name} · reference ${saver.clientCode} · ${saver.phone}${saver.created && saver.password ? ` · MOT DE PASSE TEMPORAIRE : ${saver.password} (NOUVEAU, changement obligatoire)` : " · compte existant, mot de passe non reaffiche"}`);
    for (const account of saver.accounts) {
      lines.push(`      compte ${account.accountNumber} · ${account.product}`);
    }
  }
  lines.push("");
  return lines.join("\n");
}

function writeAccountsFile(sections: AccountsSection[]) {
  const now = new Date().toLocaleString("fr-FR", { timeZone: "Africa/Lome" });
  const block = [
    `KOLLEKT - COMPTES DE DEMONSTRATION - DEVELOPPEMENT LOCAL UNIQUEMENT - ${now}`,
    "Ne jamais utiliser en production. Ne jamais publier. A conserver hors du depot Git.",
    "",
    ...sections.map(renderSection),
  ].join("\n");

  if (existsSync(ACCOUNTS_FILE)) {
    const previous = readFileSync(ACCOUNTS_FILE, "utf8");
    writeFileSync(ACCOUNTS_FILE, `${previous}\n\n===== REEXECUTION ${now} =====\n${block}`, { mode: 0o600 });
  } else {
    writeFileSync(ACCOUNTS_FILE, `${block}\n`, { mode: 0o600 });
  }
}

async function main() {
  if (process.env.NODE_ENV !== "development") {
    throw new Error("Refus : NODE_ENV doit valoir development (ex. NODE_ENV=development npm run demo:populate).");
  }
  const target = await requireLocalDatabase();
  console.log(`Base ciblee : ${target.database} · hote configure ${target.configuredHost} · hote resolu ${target.resolvedHost} · port ${target.port ?? "-"}`);
  if (!(await confirm(target))) {
    console.log("Peuplement annule.");
    return;
  }

  const admin = await prisma.user.findFirst({
    where: { platformRole: "SUPER_ADMIN" },
    orderBy: { createdAt: "asc" },
    select: { id: true, email: true },
  });
  if (!admin) throw new Error("Super Administrateur introuvable : executez d'abord le seed.");

  const sections: AccountsSection[] = [];
  for (let index = 0; index < INSTITUTIONS.length; index += 1) {
    const config = INSTITUTIONS[index];
    try {
      const section = await populateInstitution(config, admin.id, index);
      sections.push(section);
      console.log(`Institution ${config.name} : terminee.`);
    } catch (error) {
      console.error(`Institution ${config.name} : echec - ${error instanceof Error ? error.message : "erreur inconnue"}`);
      throw error;
    }
  }

  writeAccountsFile(sections);
  console.log("\nPeuplement termine. Fichier comptes_test.txt mis a jour (secrets non affiches).");
  console.log(JSON.stringify(tally, null, 2));
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
