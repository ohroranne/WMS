"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import {
  requestPurchaseReturn,
  type RequestReturnState,
} from "@/app/(employee)/purchases/actions";

const initialState: RequestReturnState = { ok: false };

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

type PickedPhoto = { file: File; url: string };

// Story 4.4 — 신청자 반품 요청 폼(경로 A). 결제완료·수령확인 행에서 펼쳐 사용한다.
// 사유 메모 필수 + 파손/반품 영수증 사진(선택·multiple) → requestPurchaseReturn.
// 기본 접힘(번거롭지 않게). 잔액은 관리자 확정 시점에만 복원됨을 안내.
export function ReturnRequestForm({ requestId }: { requestId: string }) {
  const [state, formAction] = useActionState(
    requestPurchaseReturn,
    initialState,
  );
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [photos, setPhotos] = useState<PickedPhoto[]>([]);
  const [photoError, setPhotoError] = useState<string | null>(null);

  const carrierRef = useRef<HTMLInputElement>(null); // 실제 제출(name="returnPhoto")
  const cameraRef = useRef<HTMLInputElement>(null);
  const galleryRef = useRef<HTMLInputElement>(null);

  // 최신 photos 를 ref 로 보관 — 언마운트 시점에 object URL 정리(메모리 누수 방지).
  const photosRef = useRef<PickedPhoto[]>([]);
  photosRef.current = photos;
  useEffect(() => {
    return () => {
      for (const p of photosRef.current) URL.revokeObjectURL(p.url);
    };
  }, []);

  // 요청 성공 시 폼 초기화 + 접기.
  useEffect(() => {
    if (state.ok) {
      for (const p of photosRef.current) URL.revokeObjectURL(p.url);
      setPhotos([]);
      setReason("");
      setPhotoError(null);
      setOpen(false);
      if (carrierRef.current) carrierRef.current.value = "";
    }
  }, [state.ok]);

  // 상태(File[]) → 제출용 캐리어 input 의 .files 재주입(누적·삭제가 폼 전송과 일치).
  function syncCarrier(next: PickedPhoto[]) {
    const dt = new DataTransfer();
    for (const p of next) dt.items.add(p.file);
    if (carrierRef.current) carrierRef.current.files = dt.files;
  }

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

  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="mt-2 rounded-md border border-orange-300 bg-white px-3 py-1.5 text-xs font-medium text-orange-700 hover:bg-orange-50"
      >
        반품 요청
      </button>
    );
  }

  const canSubmit = reason.trim().length >= 1;

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-3 rounded-md border border-orange-200 bg-orange-50/40 p-3">
      <input type="hidden" name="requestId" value={requestId} />

      {!state.ok && state.message ? (
        <p
          role="alert"
          className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-800"
        >
          {state.message}
        </p>
      ) : null}

      <label className="flex flex-col gap-1 text-sm">
        <span className="font-medium text-gray-700">
          반품 사유<span className="ml-1 text-red-500">*</span>
        </span>
        <textarea
          name="reason"
          required
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={2}
          maxLength={500}
          placeholder="예: 불량/파손, 오배송, 단순 변심 등"
          className="rounded-md border border-gray-300 px-3 py-2 text-sm focus:border-brand-navy focus:outline-none"
        />
      </label>

      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-gray-700">
          반품 증빙 사진 (선택)
        </span>

        {/* 제출용 캐리어(숨김) — 누적 File[] 을 .files 에 담아 전송. */}
        <input
          ref={carrierRef}
          name="returnPhoto"
          type="file"
          accept={ACCEPT}
          multiple
          className="hidden"
          tabIndex={-1}
          aria-hidden="true"
        />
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
            className="rounded-md border border-brand-navy bg-white px-3 py-1.5 text-xs font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
          >
            📷 카메라로 촬영
          </button>
          <button
            type="button"
            onClick={() => galleryRef.current?.click()}
            className="rounded-md border border-brand-navy bg-white px-3 py-1.5 text-xs font-medium text-brand-navy hover:bg-brand-navy hover:text-white"
          >
            🖼 갤러리에서 선택
          </button>
        </div>
        <p className="text-xs text-gray-500">
          파손·반품 영수증이 있으면 첨부해 주세요. 없으면 비워 두셔도 됩니다.
        </p>
        {photoError ? (
          <p className="text-xs text-red-600">{photoError}</p>
        ) : null}

        {photos.length > 0 ? (
          <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-4">
            {photos.map((p, i) => (
              <div
                key={p.url}
                className="relative overflow-hidden rounded-md border border-gray-200"
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={p.url}
                  alt={`반품 사진 ${i + 1}`}
                  className="h-20 w-full object-cover"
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
      </div>

      <p className="text-xs text-gray-500">
        반품 요청 후 관리자 확정 시점에 잔액이 복원됩니다.
      </p>

      <div className="flex items-center gap-2">
        <SubmitButton disabled={!canSubmit} />
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-md px-3 py-2 text-sm text-gray-500 hover:text-gray-700"
        >
          취소
        </button>
      </div>
    </form>
  );
}

function SubmitButton({ disabled }: { disabled: boolean }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending || disabled}
      className="rounded-lg bg-orange-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:cursor-not-allowed disabled:opacity-60"
    >
      {pending ? "요청 중…" : "반품 요청"}
    </button>
  );
}
