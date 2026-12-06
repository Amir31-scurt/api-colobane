import "dotenv/config";
import { PrismaClient } from "@prisma/client";

const prisma = new PrismaClient();

const DELIVERY_METHODS = [
  { name: "Livraison à domicile (Coursier Moto)", code: "STANDARD" },
  { name: "Retrait en boutique (Gratuit)", code: "SELF_COLLECT" },
];

interface ZoneSeed {
  name: string;
  city: string;
  baseFee: number;
  minAmountFree: number | null;
  locations: { name: string; latitude: number; longitude: number }[];
}

// Tarifs réalistes Dakar uniquement (croisés Paps / Tiak-Tiak / e-commerce Dakar)
// Autres régions volontairement non activées pour le moment.
const DAKAR_ZONES: ZoneSeed[] = [
  {
    name: "Dakar Centre",
    city: "Dakar",
    baseFee: 1500,
    minAmountFree: null,
    locations: [
      { name: "Plateau", latitude: 14.6708, longitude: -17.438 },
      { name: "Médina", latitude: 14.6826, longitude: -17.4487 },
      { name: "Colobane", latitude: 14.6914, longitude: -17.4455 },
      { name: "Fass", latitude: 14.6889, longitude: -17.4547 },
      { name: "Gueule Tapée", latitude: 14.6852, longitude: -17.4586 },
      { name: "Point E", latitude: 14.6968, longitude: -17.4609 },
      { name: "Fann / Fann Résidence", latitude: 14.6932, longitude: -17.4685 },
      { name: "Amitié", latitude: 14.7024, longitude: -17.4582 },
      { name: "Zone B", latitude: 14.7031, longitude: -17.4626 },
      { name: "Sacré-Cœur", latitude: 14.7145, longitude: -17.4675 },
      { name: "Liberté 1 à 6", latitude: 14.7165, longitude: -17.4565 },
      { name: "Sicap Baobab", latitude: 14.7072, longitude: -17.4573 },
      { name: "Dieuppeul / Derklé", latitude: 14.7186, longitude: -17.4508 },
      { name: "Grand Dakar", latitude: 14.7038, longitude: -17.4519 },
      { name: "HLM", latitude: 14.7098, longitude: -17.4416 },
      { name: "Hann Maristes", latitude: 14.7364, longitude: -17.4337 },
    ],
  },
  {
    name: "Dakar Ouest & Almadies",
    city: "Dakar",
    baseFee: 2000,
    minAmountFree: null,
    locations: [
      { name: "Mermoz", latitude: 14.7089, longitude: -17.4754 },
      { name: "Cité Keur Gorgui", latitude: 14.7118, longitude: -17.4681 },
      { name: "Ouakam", latitude: 14.7244, longitude: -17.4906 },
      { name: "Mamelles", latitude: 14.7289, longitude: -17.5015 },
      { name: "Ngor", latitude: 14.7495, longitude: -17.5153 },
      { name: "Almadies", latitude: 14.7458, longitude: -17.5142 },
      { name: "Yoff", latitude: 14.7534, longitude: -17.4733 },
      { name: "Virage", latitude: 14.7518, longitude: -17.4982 },
    ],
  },
  {
    name: "Dakar Nord & Parcelles",
    city: "Dakar",
    baseFee: 2000,
    minAmountFree: null,
    locations: [
      { name: "Grand Yoff", latitude: 14.7376, longitude: -17.4547 },
      { name: "Parcelles Assainies", latitude: 14.7647, longitude: -17.4426 },
      { name: "Patte d'Oie", latitude: 14.7462, longitude: -17.4421 },
      { name: "Nord Foire", latitude: 14.7514, longitude: -17.4654 },
      { name: "Ouest Foire", latitude: 14.7455, longitude: -17.4718 },
      { name: "Cité Mixta", latitude: 14.7484, longitude: -17.4559 },
      { name: "Scat Urbam", latitude: 14.7351, longitude: -17.4596 },
      { name: "Cambérène", latitude: 14.7697, longitude: -17.4278 },
      { name: "Hann Bel-Air", latitude: 14.7219, longitude: -17.4322 },
    ],
  },
  {
    name: "Pikine & Guédiawaye",
    city: "Dakar",
    baseFee: 2500,
    minAmountFree: null,
    locations: [
      { name: "Pikine", latitude: 14.7549, longitude: -17.3907 },
      { name: "Thiaroye", latitude: 14.7495, longitude: -17.3728 },
      { name: "Guédiawaye", latitude: 14.7764, longitude: -17.3982 },
      { name: "Golf Sud", latitude: 14.7726, longitude: -17.4163 },
      { name: "Sam Notaire", latitude: 14.7751, longitude: -17.4052 },
      { name: "Wakhinane Nimzatt", latitude: 14.7824, longitude: -17.3864 },
      { name: "Yeumbeul", latitude: 14.7736, longitude: -17.3568 },
    ],
  },
  {
    name: "Keur Massar & Mbao",
    city: "Dakar",
    baseFee: 3000,
    minAmountFree: null,
    locations: [
      { name: "Keur Massar", latitude: 14.7827, longitude: -17.3133 },
      { name: "Malika", latitude: 14.7946, longitude: -17.3358 },
      { name: "Mbao", latitude: 14.7416, longitude: -17.3264 },
      { name: "Zac Mbao", latitude: 14.7489, longitude: -17.3175 },
      { name: "Jaxaay", latitude: 14.7761, longitude: -17.2912 },
      { name: "Tivaouane Peulh", latitude: 14.8035, longitude: -17.2879 },
    ],
  },
  {
    name: "Rufisque & Diamniadio",
    city: "Dakar",
    baseFee: 3500,
    minAmountFree: null,
    locations: [
      { name: "Rufisque", latitude: 14.7167, longitude: -17.2667 },
      { name: "Bargny", latitude: 14.6928, longitude: -17.2275 },
      { name: "Sangalkam", latitude: 14.7824, longitude: -17.2272 },
      { name: "Sébikotane", latitude: 14.7469, longitude: -17.1369 },
      { name: "Diamniadio", latitude: 14.7192, longitude: -17.1856 },
      { name: "Lac Rose", latitude: 14.8386, longitude: -17.2328 },
    ],
  },
];

async function main() {
  console.log("🚀 Seeding Dakar delivery methods, zones & neighborhoods (non-destructive)...");

  // 1. Delivery Methods (idempotent upsert by unique code)
  for (const method of DELIVERY_METHODS) {
    await prisma.deliveryMethod.upsert({
      where: { code: method.code },
      update: { name: method.name, isActive: true },
      create: { name: method.name, code: method.code, isActive: true },
    });
  }
  console.log(`✅ ${DELIVERY_METHODS.length} delivery methods ready.`);

  // 2. Delivery Zones & Reference Locations (idempotent find-or-create by name)
  let zonesCreated = 0;
  let locationsCreated = 0;

  for (const z of DAKAR_ZONES) {
    let zone = await prisma.deliveryZone.findFirst({
      where: { name: z.name },
    });

    if (!zone) {
      zone = await prisma.deliveryZone.create({
        data: {
          name: z.name,
          city: z.city,
          baseFee: z.baseFee,
          minAmountFree: z.minAmountFree,
          isActive: true,
        },
      });
      zonesCreated++;
    } else {
      zone = await prisma.deliveryZone.update({
        where: { id: zone.id },
        data: {
          city: z.city,
          baseFee: z.baseFee,
          minAmountFree: z.minAmountFree,
          isActive: true,
        },
      });
    }

    for (const loc of z.locations) {
      const existingLoc = await prisma.referenceLocation.findFirst({
        where: { name: loc.name },
      });

      if (!existingLoc) {
        await prisma.referenceLocation.create({
          data: {
            name: loc.name,
            latitude: loc.latitude,
            longitude: loc.longitude,
            city: z.city,
            deliveryZoneId: zone.id,
            isActive: true,
          },
        });
        locationsCreated++;
      } else {
        await prisma.referenceLocation.update({
          where: { id: existingLoc.id },
          data: {
            latitude: loc.latitude,
            longitude: loc.longitude,
            city: z.city,
            deliveryZoneId: zone.id,
            isActive: true,
          },
        });
      }
    }
  }

  const [totalMethods, totalZones, totalLocations] = await Promise.all([
    prisma.deliveryMethod.count(),
    prisma.deliveryZone.count(),
    prisma.referenceLocation.count(),
  ]);

  console.log(
    `✅ Done! Methods=${totalMethods}, Zones=${totalZones} (+${zonesCreated}), Locations=${totalLocations} (+${locationsCreated})`
  );
}

main()
  .catch((e) => {
    console.error("❌ Seed delivery failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
