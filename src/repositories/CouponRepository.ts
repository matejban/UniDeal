import type { Coupon } from "@/domain/Coupon";

// Baza je odbila novi kupon jer student za ponudu „jednom po studentu” već ima izdan ili iskorišten kupon (F-021).
export class CouponLimitError extends Error {
  constructor() {
    super("Student već ima kupon za ponudu koja se koristi jednom");
  }
}

export interface CouponRepository {
  // sprema novi kupon; vraća null ako taj kod već postoji.
  // Baci CouponLimitError ako baza odbije kupon zbog ograničenja „jednom po studentu”.
  create(offerId: string, studentId: string, code: string): Promise<Coupon | null>;
  findById(id: string): Promise<Coupon | undefined>;
  // svi kuponi jednog studenta za jednu ponudu (F-021)
  findByStudentAndOffer(studentId: string, offerId: string): Promise<Coupon[]>;
}
