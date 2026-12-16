import { generateCouponCode, type Coupon } from "../domain/Coupon";
import type { User } from "@/domain/User";
import { CouponLimitError, type CouponRepository } from "../repositories/CouponRepository";
import type { OfferRepository } from "@/repositories/OfferRepository";

// rezultat generiranja: kupon ili razlog zašto ga nema
export type IssueResult =
  | { ok: true; coupon: Coupon }
  | { ok: false; reason: "nepotvrden" | "ponuda" | "iskoristen" };

export class CouponService {
  constructor(
    private readonly coupons: CouponRepository,
    private readonly offers: OfferRepository,
  ) {}

  // generiranje kupona (F-020, F-004)
  async issue(user: User, offerId: string): Promise<IssueResult> {
    // samo potvrđeni student
    if (!user.isVerifiedStudent()) {
      return { ok: false, reason: "nepotvrden" };
    }

    // ponuda mora postojati i biti aktivna
    const offer = await this.offers.findById(offerId);
    if (!offer || !offer.isActive()) {
      return { ok: false, reason: "ponuda" };
    }

    // jednom po studentu (F-021)
    if (offer.isOncePerStudent()) {
      const existing = await this.existing(user.id, offerId);
      if (existing) {
        return existing;
      }
    }

    // ako se kod slučajno ponovi, probaj s novim (najviše 3 puta)
    for (let i = 0; i < 3; i++) {
      let coupon: Coupon | null;
      try {
        coupon = await this.coupons.create(offerId, user.id, generateCouponCode());
      } catch (e) {
        // Dva zahtjeva u isto vrijeme (npr. dvostruki klik): baza je propustila samo prvi, pa ovaj dobiva njegov kupon.
        if (e instanceof CouponLimitError) {
          const existing = await this.existing(user.id, offerId);
          if (existing) {
            return existing;
          }
        }
        throw e;
      }
      if (coupon) {
        return { ok: true, coupon: coupon };
      }
    }
    throw new Error("Generiranje jedinstvenog koda nije uspjelo.");
  }

  async getCoupon(id: string): Promise<Coupon | undefined> {
    return this.coupons.findById(id);
  }

  // Što student već ima za ponudu „jednom po studentu”: razlog odbijanja ako ju je iskoristio,
  // važeći kupon ako ga ima, a null ako smije dobiti novi. Iskorišten kupon ima prednost pred važećim,
  // neovisno o redoslijedu kojim ih baza vrati.
  private async existing(studentId: string, offerId: string): Promise<IssueResult | null> {
    const coupons = await this.coupons.findByStudentAndOffer(studentId, offerId);
    if (coupons.some((c) => c.status === "iskoristen")) {
      return { ok: false, reason: "iskoristen" };
    }
    const valid = coupons.find((c) => c.isValid());
    return valid ? { ok: true, coupon: valid } : null;
  }
}
