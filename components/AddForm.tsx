"use client";

import { useRef, useState } from "react";
import { MAX_PAGES, pagesFromFile, pagesFromSample, turnPage, type PageDraft } from "@/lib/client/pages";
import { asAppError } from "@/lib/client/reader";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Sample } from "@/lib/samples";
import { ErrorNote, useKeepPlace, type ScreenProps } from "./common";
import { CameraIcon, FileIcon, TrashIcon, TurnIcon } from "./icons";

// Listing only these types makes an iPhone convert its HEIC photos to JPEG by itself.
const ACCEPT = "image/jpeg,image/png,image/webp,image/gif,application/pdf";

async function fetchSample(file: string): Promise<Uint8Array> {
  const response = await fetch(`/samples/${file}`).catch((error: unknown) => {
    throw new AppError("offline", null, { cause: error });
  });
  if (!response.ok) throw new Error(`sample ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

export function AddForm({
  t,
  language,
  pages,
  samples,
  problem,
  isFree,
  isRead,
  onPages,
  onRead,
}: ScreenProps & {
  pages: PageDraft[];
  samples: readonly Sample[];
  /** Why live reading will not work, so that people hear it before they take a photo. */
  problem: ErrorCode | null;
  /** The free AI service must not get real personal details. */
  isFree: boolean;
  /** These pages have been read already. The promise about them has been given. */
  isRead: boolean;
  onPages: (change: (pages: PageDraft[]) => PageDraft[]) => void;
  onRead: () => void;
}) {
  const camera = useRef<HTMLInputElement>(null);
  const files = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [promised, setPromised] = useState(false);
  const needsPromise = isFree && !isRead && pages.some((page) => !page.sample);

  useKeepPlace(pages.length, ".drafts h2");

  const work = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(asAppError(e));
    } finally {
      setBusy(false);
    }
  };

  const add = (chosen: readonly File[]) =>
    work(async () => {
      let room = MAX_PAGES - pages.length;
      const added: PageDraft[] = [];
      for (const file of chosen) {
        const drafts = await pagesFromFile(file, room);
        room -= drafts.length;
        added.push(...drafts);
      }
      onPages((now) => [...now, ...added]);
    });

  const openSample = (sample: Sample) =>
    work(async () => {
      const [original, ...images] = await Promise.all([sample.file, ...(sample.pages ?? [])].map(fetchSample));
      const drafts = images.length
        ? pagesFromSample(sample.file, original!, images)
        : await pagesFromFile(new File([original as BlobPart], sample.file), MAX_PAGES);
      onPages(() => drafts.map((draft) => ({ ...draft, sample: true })));
    });

  const turn = (page: PageDraft) =>
    work(async () => {
      const turned = await turnPage(page, 90);
      onPages((now) => now.map((p) => (p.id === page.id ? turned : p)));
    });

  const inputs = [
    { ref: camera, capture: "environment" as const, multiple: false },
    { ref: files, capture: undefined, multiple: true },
  ];

  const addButtons = pages.length < MAX_PAGES && (
    <div className="add-buttons">
      <button type="button" className={pages.length ? "button" : "button button--main"} disabled={busy} onClick={() => camera.current?.click()}>
        <CameraIcon />
        {t("takePhoto")}
      </button>
      <button type="button" className="button" disabled={busy} onClick={() => files.current?.click()}>
        <FileIcon />
        {pages.length ? t("addAnother") : t("chooseFile")}
      </button>
    </div>
  );

  return (
    <main className="screen add">
      <h1>{t("addTitle")}</h1>
      {pages.length === 0 && <p className="lead">{t("addHelp")}</p>}
      {problem && <ErrorNote error={new AppError(problem)} language={language} />}

      {inputs.map(({ ref, capture, multiple }, i) => (
        <input
          key={i}
          ref={ref}
          type="file"
          hidden
          accept={capture ? "image/*" : ACCEPT}
          capture={capture}
          multiple={multiple}
          onChange={(event) => {
            const chosen = [...(event.target.files ?? [])];
            event.target.value = ""; // So the same file can be chosen again.
            if (chosen.length) void add(chosen);
          }}
        />
      ))}

      {busy && (
        <p className="working" role="status">
          {t("opening")}
        </p>
      )}
      {error && <ErrorNote error={error} language={language} />}

      {pages.length > 0 && (
        <section className="drafts">
          <h2>{t("uprightQuestion")}</h2>
          <ul>
            {pages.map((page, i) => (
              <li key={page.id}>
                {/* eslint-disable-next-line @next/next/no-img-element -- a local blob */}
                <img src={page.url} alt={t("page", { n: i + 1 })} />
                <div className="row">
                  <button type="button" className="button button--small" disabled={busy} onClick={() => void turn(page)}>
                    <TurnIcon />
                    {t("turn")}
                  </button>
                  <button
                    type="button"
                    className="button button--small"
                    disabled={busy}
                    onClick={() => onPages((now) => now.filter((p) => p.id !== page.id))}
                  >
                    <TrashIcon />
                    {t("remove")}
                  </button>
                </div>
              </li>
            ))}
          </ul>
          <div className="drafts-go">
            <p className="what-is-sent">
              {t("whatIsSent")} {isFree && <strong>{t("freeNotice")}</strong>}
            </p>
            {needsPromise && (
              <label className="promise">
                <input type="checkbox" checked={promised} onChange={(event) => setPromised(event.target.checked)} />
                {t("freePromise")}
              </label>
            )}
            <button
              type="button"
              className="button button--main button--wide"
              disabled={busy || (needsPromise && !promised)}
              onClick={onRead}
            >
              {t("readMyForm")}
            </button>
          </div>
          {addButtons}
        </section>
      )}

      {pages.length === 0 && (
        <>
          {addButtons}
          {/* People who had to tap their language could not read either of these on the first screen. */}
          {isFree && <p className="free-answers">{t("freeAnswers")}</p>}
          <p className="lead">{t("intro")}</p>
        </>
      )}

      {pages.length === 0 && samples.length > 0 && (
        <section className="samples">
          <h2>{t("orSample")}</h2>
          <p>{t("sampleNote")}</p>
          <ul>
            {samples.map((sample) => (
              <li key={sample.file}>
                <button type="button" disabled={busy} onClick={() => void openSample(sample)}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- small static thumbnails */}
                  <img src={`/samples/${sample.thumbnail}`} alt="" loading="lazy" />
                  <span lang="en" dir="ltr">
                    {sample.title}
                    <small>{sample.about}</small>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
