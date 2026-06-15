"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  confirmPurchaseReceipt,
  type ConfirmReceiptState,
} from "@/app/(employee)/purchases/actions";

const initialState: ConfirmReceiptState = { ok: false };

// 클라이언트 1차 검증(서버 경계에서 다시 검증 — 클라이언트만 믿지 않음).
const ALLOWED_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
]);
const MAX_BYTES = 10 * 1024 * 1024; // 10MB (서버 saveImage 와 동일 상한)
const ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif,.jfif";

export type ReceiptCandidate = {
  id: string;
  itemUrl: string;
  estimatedAmount: number;
};

type PickedPhoto = { file: File; url: string };

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
}

// Story 4.3 — 묶음 수령 확인 폼(클라이언트). 결제완료(PURCHASED) 신청 후보를 체크박스로
// 선택 → 모아 찍은 공용 물품 사진(1장+) + 수령·보관 책임 확인 → confirmPurchaseReceipt.
// 선택 id 들을 requestIds JSON 숨김 input 으로 직렬화(BatchPaymentForm 동형).
//
// 물품 사진 입력 구조:
//  - 제출용 캐리어 input(name="product", 숨김): 누적 File[] 을 DataTransfer 로 .files 에 재주입.
//  - 카메라 소스(capture="environment")·갤러리 소스(multiple) 두 input: 고른 파일을 캐리어로 합류.
//    → 카메라 촬영과 갤러리 다중 선택을 모두 지원하며 여러 번 나눠 골라도 누적된다.
//  썸네일 미리보기·사진별 삭제 제공. 클라 1차 검증(선택·사진·체크)은 제출 차단용, 서버가 최종 진실.
export function ReceiptConfirmForm({
  candidates,
}: {
  candidates: ReceiptCandidate[];
}) {
  const [state, formAction] = useActionState(
    confirmPurchaseReceipt,
    initialState,
  );
  const [checked, setChecked] = useState<Record<string, boolean>>({});
  const [acknowledged, setAcknowledged] = useState(false);
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const carrierRef = useRef<HTMLInputElement>(null); // 실제 제출(name="product")
  const cameraRef = useRef<HTMLInputElement>(null); // 카메라 소스
  const galleryRef = useRef<HTMLInputElement>(null); // 갤러리 소스

  // 최신 photos 를 ref 로 보관 — 언마운트 시점에만 모든 object URL 정리(메모리 누수 방지).
  const photosRef = useRef<PickedPhoto[]>([]);
  photosRef.current = photos;
  useEffect(() => {
    return () => {
      for (const p of photosRef.current) URL.revokeObjectURL(p.url);
    };
  }, []);

  // 상태(File[]) → 제출용 캐리어 input 의 .files 재주입. 누적·삭제가 폼 전송과 일치하게.
  function syncCarrier(next: PickedPhoto[]) {
    const dt = new DataTransfer();
    for (const p of next) dt.items.add(p.file);
    if (carrierRef.current) carrierRef.current.files = dt.files;
  }

  // 카메라/갤러리에서 고른 파일을 기존 목록에 누적(같은 이름·크기·수정시각은 중복으로 무시).
  // 소스 input 은 처리 후 value 를 비워 같은 파일 재선택·재촬영을 허용한다.
  function handleAddFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const picked = Array.from(e.target.files ?? []);
    e.target.value = "";
    if (picked.length === 0) return;

    const merged = [...photos];
    let error: string | null = null;
    for (const f of picked) {
      if (!ALLOWED_MIME.has(f.type)) {
        error = "지원하지 않는 이미지 형식입니다. (JPG/PNG/WebP/HEIC)";
        continue;
      }
      if (f.size > MAX_BYTES) {
        error = "사진 용량은 10MB 이하만 업로드할 수 있습니다.";
        continue;
      }
      const dup = merged.some(
        (m) =>
          m.file.name === f.name &&
          m.file.size === f.size &&
          m.file.lastModified === f.lastModified,
      );
      if (dup) continue;
      merged.push({ file: f, url: URL.createObjectURL(f) });
    }
    setPhotos(merged);
    setPhotoError(error);
    syncCarrier(merged);
  }

  function removePhoto(index: number) {
    const target = photos[index];
    if (target) URL.revokeObjectURL(target.url);
    const next = photos.filter((_, i) => i !== index);
    setPhotos(next);
    setPhotoError(null);
    syncCarrier(next);
  }

  // 수령 확인 성공 시 폼 초기화(파일·체크·미리보기 정리).
  useEffect(() => {
    if (state.ok) {
      for (const p of photosRef.current) URL.revokeObjectURL(p.url);
      setPhotos([]);
      setChecked({});
      setAcknowledged(false);
      setPhotoError(null);
      if (carrierRef.current) carrierRef.current.value = "";
    }
    // 정리 대상은 photosRef(ref)로 접근하므로 deps 는 state.ok 만으로 충분.
  }, [state.ok]);

  function isChecked(id: string): boolean {
    return checked[id] ?? false;
  }
  function toggle(id: string, value: boolean) {
    setChecked((p) => ({ ...p, [id]: value }));
  }

  const selectedIds = candidates
    .filter((c) => isChecked(c.id))
    .map((c) => c.id);
  const canSubmit =
    selectedIds.length >= 1 && photos.length >= 1 && acknowledged;

  return (
    <form action={formAction} className="flex flex-col gap-5">
      <input
        type="hidden"
        name="requestIds"
        value={JSON.stringify(selectedIds)}
      />

      {state.ok ? (
        <p
          role="status"
          className="rounded-md bg-green-50 px-3 py-2 text-sm text-green-800"
        >
          {state.message ?? "수령을 확인했습니다."}
        </p>
      ) : null}
      {!state.ok && state.message ? (
        <p
          role="alert"
          className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.message}
        </p>
      ) : null}

      <p className="text-xs text-gray-500">
        같이 배송된 여러 건은 함께 선택해 한 번에 수령 확인할 수 있습니다.
        <br />
        모아 찍은 사진 한 장이 선택한 모든 건의 증빙으로 연결됩니다.
      </p>

      <ul className="flex flex-col gap-2">
        {candidates.map((c) => (
          <li
            key={c.id}
            className="flex flex-wrap items-center gap-3 rounded-lg border border-gray-200 bg-white p-3"
          >
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={isChecked(c.id)}
                onChange={(e) => toggle(c.id, e.target.checked)}
                className="h-4 w-4 accent-brand-navy"
              />
              포함
            </label>
            <a
              href={c.itemUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="max-w-[14rem] truncate text-sm text-brand-blue underline"
              title={c.itemUrl}
            >
              {hostOf(c.itemUrl)}
            </a>
            <span className="ml-auto text-sm text-gray-500">
              예상 {c.estimatedAmount.toLocaleString("ko-KR")}원
            </span>
          </li>
        ))}
      </ul>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-gray-700">
          물품 실물 사진 (여러 장 가능)
          <span className="ml-1 text-red-500">*</span>
        </span>

        {/* 제출용 캐리어 — 누적 File[] 을 .files 에 담아 전송(숨김, 직접 클릭 안 함). */}
        <input
          ref={carrierRef}
          name="product"
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />
        {/* 카메라 소스 — 촬영 1장씩. capture 로 후면 카메라 우선. */}
        <input
          ref={cameraRef}
          type="file"
          accept={ACCEPT}
          capture="environment"
          onChange={handleAddFiles}
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />
        {/* 갤러리 소스 — 여러 장 한 번에. capture 없음(다중 선택 허용). */}
        <input
          ref={galleryRef}
          type="file"
          accept={ACCEPT}
          multiple
          onChange={handleAddFiles}
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => cameraRef.current?.click()}
            className="rounded-md border border-brand-navy bg-white px-3 py-2 text-sm font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
          >
            📷 카메라로 촬영
          </button>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className="rounded-md border border-brand-navy bg-white px-3 py-2 text-sm font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
          >
            🖼 갤러리에서 선택 (여러 장)
          </button>
        </div>

        <p className="text-xs text-gray-500">
          촬영·선택을 여러 번 나눠 해도 모두 누적됩니다. 잘못 올린 사진은 아래에서
          삭제할 수 있습니다.
        </p>
        {photoError ? (
          <p className="text-xs text-red-600">{photoError}</p>
        ) : null}

        {photos.length > 0 ? (
          <div className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map((p, i) => (
              <div
                key={p.url}
                className="relative overflow-hidden rounded-md border border-gray-200"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.url}
                  alt={`물품 사진 ${i + 1}`}
                  className="h-24 w-full object-cover"
                />
                <button
                  type="button"
                  onClick={() => removePhoto(i)}
                  aria-label={`사진 ${i + 1} 삭제`}
                  className="absolute right-1 top-1 flex h-6 w-6 items-center justify-center rounded-full bg-black/60 text-sm font-bold text-white hover:bg-black/80"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        ) : null}
        {photos.length > 0 ? (
          <p className="text-xs text-gray-500">첨부 {photos.length}장</p>
        ) : null}
      </div>

      <label className="flex items-start gap-2 text-sm text-gray-700">
        <input
          type="checkbox"
          name="acknowledged"
          required
          checked={acknowledged}
          onChange={(e) => setAcknowledged(e.target.checked)}
          className="mt-0.5 h-4 w-4 accent-brand-navy"
        />
        <span>
          냉장·냉동 식품의 수령·보관 책임이 신청자 본인에게 있음을 확인했습니다.
          <span className="mt-0.5 block text-xs text-gray-400">
            ※ 보관 책임 안내는 구매 신청 화면에 안내되어 있습니다.
          </span>
        </span>
      </label>

      <div className="flex items-center justify-between border-t border-gray-200 pt-4">
        <p className="text-sm text-gray-600">
          선택 <span className="font-semibold text-brand-navy">
            {selectedIds.length}
          </span>
          건 · 사진 {photos.length}장
        </p>
        <ConfirmButton disabled={!canSubmit} />
      </div>
    </form>
  );
}

function ConfirmButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="rounded-lg bg-brand-navy px-5 py-3 text-base font-semibold text-white transition-colors hover:bg-brand-blue disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "확인 중…" : "수령 확인"}
    </button>
  );
}
