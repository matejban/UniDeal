import type { DiscountType, Offer, UsageLimit } from "@/domain/Offer";

export type OfferInput = {
  title: string;
  description: string;
  categoryId: string;
  discountType: DiscountType;
  discountValue: number;
  validUntil: string;
  conditions: string;
  usageLimit: UsageLimit;
};

export interface OfferRepository {
  // Javno vidljive ponude, neovisno o tome tko je prijavljen.
  findAll(): Promise<Offer[]>;
  findById(id: string): Promise<Offer | undefined>;
  // Sve ponude partnera koje prijavljeni korisnik smije vidjeti; vlasnik vidi i nacrte.
  findByPartner(partnerId: string): Promise<Offer[]>;
  // nova ponuda je uvijek nacrt, vraća id. photoUrl je javni URL već učitane fotografije ili null.
  // Fotografija ide u isti upis kao i ponuda, da ponuda ne ostane spremljena bez nje.
  create(partnerId: string, data: OfferInput, photoUrl: string | null): Promise<string>;
  // photoUrl se mijenja samo ako je zadan; bez njega postojeća fotografija ostaje.
  update(id: string, data: OfferInput, photoUrl?: string): Promise<void>;
  // Ima li ponuda iskorištenih kupona. Takvu ponudu partner ne može obrisati (RLS), jer bi s njom
  // nestali kuponi, recenzije i statistika.
  hasRedeemedCoupons(id: string): Promise<boolean>;
  delete(id: string): Promise<void>;
}
