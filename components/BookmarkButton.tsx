"use client";

import { useSyncExternalStore } from "react";
import { Bookmark } from "lucide-react";

interface BookmarkButtonProps {
  postId: string;
}

const STORAGE_KEY = "bookmarked_posts";

function readBookmarkedIds(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) || "[]"
    );
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === "string")
      : [];
  } catch {
    return [];
  }
}

function subscribeBookmarks(callback: () => void) {
  if (typeof window === "undefined") return () => {};
  const handleStorage = (event: StorageEvent) => {
    if (!event.key || event.key === STORAGE_KEY) {
      callback();
    }
  };
  window.addEventListener("storage", handleStorage);
  return () => window.removeEventListener("storage", handleStorage);
}

const emptyIds: string[] = [];
let cachedRaw: string | null = null;
let cachedIds: string[] = emptyIds;

function getBookmarksSnapshot(): string[] {
  if (typeof window === "undefined") return emptyIds;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (raw === cachedRaw) {
    return cachedIds;
  }
  cachedRaw = raw;
  cachedIds = readBookmarkedIds();
  return cachedIds;
}

export default function BookmarkButton({ postId }: BookmarkButtonProps) {
  const bookmarkedIds = useSyncExternalStore(
    subscribeBookmarks,
    getBookmarksSnapshot,
    () => emptyIds
  );
  const isBookmarked = bookmarkedIds.includes(postId);

  const toggleBookmark = () => {
    const saved = readBookmarkedIds();
    const updated = saved.includes(postId)
      ? saved.filter((id) => id !== postId)
      : [...saved, postId];

    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(updated));
    window.dispatchEvent(new StorageEvent("storage", { key: STORAGE_KEY }));
  };

  return (
    <button
      onClick={toggleBookmark}
      className={`p-2 rounded-lg border transition-colors flex items-center gap-2 text-sm font-medium ${
        isBookmarked
          ? "bg-blue-600 text-white border-blue-600"
          : "bg-background hover:bg-muted border-border"
      }`}
    >
      <Bookmark className={`w-4 h-4 ${isBookmarked ? "fill-current" : ""}`} />
      {isBookmarked ? "Saved" : "Save for later"}
    </button>
  );
}
