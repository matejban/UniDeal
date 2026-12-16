import { beforeEach, describe, expect, it } from "vitest";
import { Coupon, type CouponStatus } from "../domain/Coupon";
import { Offer, type OfferStatus, type UsageLimit } from "../domain/Offer";
import { User } from "../domain/User";
import { CouponLimitError, type CouponRepository } from "../repositories/CouponRepository";
import type { OfferRepository } from "@/repositories/OfferRepository";
import { CouponService } from "./CouponService";

const student = new User("s1", "ana@fer.hr", "student", "potvrden", "FER");

function offer(usageLimit: UsageLimit, status: OfferStatus = "aktivna", validUntil = "2999-12-31") {
  return new Offer("o1", "p1", "Kava", "Opis", "Hrana", "postotak", 20, validUntil, "", status, usageLimit, "hrana", null);
}

function coupon(id: string, status: CouponStatus, validUntil = "2999-12-31") {
  return new Coupon(id, "o1", "s1", `KOD${id}`, status, new Date(), validUntil);
}

// Lažni repozitorij: pamti kupone, a po potrebi oponaša odbijanje baze.
class FakeCoupons implements CouponRepository {
  rows: Coupon[] = [];
  created = 0;
  // Koliko će prvih poziva create vratiti null (kod već postoji).
  duplicateCodes = 0;
  // Oponaša drugi zahtjev koji je stigao prvi: baza odbija kupon, a u tablici se pojavljuje tuđi.
  raceWinner: Coupon | undefined;

  async create(offerId: string, studentId: string, code: string) {
    if (this.raceWinner) {
      this.rows.push(this.raceWinner);
      this.raceWinner = undefined;
      throw new CouponLimitError();
    }
    if (this.duplicateCodes > 0) {
      this.duplicateCodes--;
      return null;
    }
    const created = new Coupon(`c${++this.created}`, offerId, studentId, code, "izdan", new Date(), "2999-12-31");
    this.rows.push(created);
    return created;
  }
  async findById(id: string) {
    return this.rows.find((c) => c.id === id);
  }
  async findByStudentAndOffer(studentId: string, offerId: string) {
    return this.rows.filter((c) => c.studentId === studentId && c.offerId === offerId);
  }
}

describe("CouponService.issue", () => {
  let coupons: FakeCoupons;
  let current: Offer | undefined;
  let service: CouponService;

  beforeEach(() => {
    coupons = new FakeCoupons();
    current = offer("neograniceno");
    service = new CouponService(coupons, { findById: async () => current } as unknown as OfferRepository);
  });

  it("potvrđeni student dobiva kupon za aktivnu ponudu", async () => {
    const result = await service.issue(student, "o1");
    expect(result.ok).toBe(true);
    expect(coupons.rows).toHaveLength(1);
  });

  it("nepotvrđeni student i partner ne dobivaju kupon (F-004)", async () => {
    const unverified = new User("s2", "ana@gmail.com", "student", "nepotvrden", null);
    const partner = new User("p1", "kafic@example.com", "partner", null, null);
    expect(await service.issue(unverified, "o1")).toEqual({ ok: false, reason: "nepotvrden" });
    expect(await service.issue(partner, "o1")).toEqual({ ok: false, reason: "nepotvrden" });
    expect(coupons.rows).toHaveLength(0);
  });

  it("nema kupona za nepostojeću, neobjavljenu ni isteklu ponudu", async () => {
    current = undefined;
    expect(await service.issue(student, "o1")).toEqual({ ok: false, reason: "ponuda" });
    current = offer("neograniceno", "nacrt");
    expect(await service.issue(student, "o1")).toEqual({ ok: false, reason: "ponuda" });
    current = offer("neograniceno", "aktivna", "2000-01-01");
    expect(await service.issue(student, "o1")).toEqual({ ok: false, reason: "ponuda" });
  });

  it("ponuda bez ograničenja daje novi kupon pri svakom zahtjevu", async () => {
    await service.issue(student, "o1");
    await service.issue(student, "o1");
    expect(coupons.rows).toHaveLength(2);
  });

  it("jednom po studentu: postojeći važeći kupon vraća se umjesto novog (F-021)", async () => {
    current = offer("jednom_po_studentu");
    const first = await service.issue(student, "o1");
    const second = await service.issue(student, "o1");
    expect(second).toEqual(first);
    expect(coupons.rows).toHaveLength(1);
  });

  it("jednom po studentu: nakon iskorištenja nema novog kupona (F-021)", async () => {
    current = offer("jednom_po_studentu");
    coupons.rows.push(coupon("1", "iskoristen"));
    expect(await service.issue(student, "o1")).toEqual({ ok: false, reason: "iskoristen" });
    expect(coupons.rows).toHaveLength(1);
  });

  it("jednom po studentu: iskorišten kupon ima prednost pred važećim, neovisno o redoslijedu", async () => {
    current = offer("jednom_po_studentu");
    coupons.rows.push(coupon("1", "izdan"), coupon("2", "iskoristen"));
    expect(await service.issue(student, "o1")).toEqual({ ok: false, reason: "iskoristen" });
  });

  it("jednom po studentu: kad baza odbije istodobni zahtjev, student dobiva već izdan kupon", async () => {
    current = offer("jednom_po_studentu");
    const winner = coupon("9", "izdan");
    coupons.raceWinner = winner;
    expect(await service.issue(student, "o1")).toEqual({ ok: true, coupon: winner });
    expect(coupons.rows).toEqual([winner]);
  });

  it("kod koji već postoji zamjenjuje se novim", async () => {
    coupons.duplicateCodes = 2;
    expect((await service.issue(student, "o1")).ok).toBe(true);
  });

  it("nakon tri zauzeta koda javlja grešku", async () => {
    coupons.duplicateCodes = 3;
    await expect(service.issue(student, "o1")).rejects.toThrow("Generiranje jedinstvenog koda nije uspjelo.");
  });
});
