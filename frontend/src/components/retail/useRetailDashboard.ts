'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BatchType,
  ImageAnalysisType,
  InventoryItemType,
  RecommendationsReportType,
  ScoringReportType,
  StorageHistoryPointType,
  StorageReportType,
} from './types';

export function useRetailData(authToken: string) {
  const [items, setItems] = useState<InventoryItemType[]>([]);
  const [batches, setBatches] = useState<BatchType[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchInventoryAndBatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [batchRes, itemRes] = await Promise.all([
        fetch('/api/v1/inventory/batches', { headers }),
        fetch('/api/v1/inventory/items', { headers }),
      ]);
      if (!batchRes.ok || !itemRes.ok) {
        throw new Error('Inventory did not load. Check your connection and try again.');
      }
      const [bData, iData] = await Promise.all([batchRes.json(), itemRes.json()]);
      setBatches(bData);
      setItems(iData);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inventory did not load. Try again.');
    } finally {
      setLoading(false);
    }
  }, [authToken]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (active) void fetchInventoryAndBatches();
    });
    return () => {
      active = false;
    };
  }, [fetchInventoryAndBatches]);

  const fetchItemDetails = useCallback(
    async (itemId: string) => {
      const headers = { Authorization: `Bearer ${authToken}` };
      const [, imgRes, stgRes, histRes, scoreRes, recRes] = await Promise.all([
        fetch(`/api/v1/freshness/item/${itemId}`, { headers }),
        fetch(`/api/v1/image-analysis/item/${itemId}`, { headers }),
        fetch(`/api/v1/storage/item/${itemId}`, { headers }),
        fetch(`/api/v1/storage/item/${itemId}/history`, { headers }),
        fetch(`/api/v1/scoring/item/${itemId}`, { headers }),
        fetch(`/api/v1/recommendation/item/${itemId}`, { headers }),
      ]);
      return {
        analyses: (imgRes.ok ? await imgRes.json() : []) as ImageAnalysisType[],
        storage: (stgRes.ok ? await stgRes.json() : null) as StorageReportType | null,
        history: (histRes.ok ? await histRes.json() : []) as StorageHistoryPointType[],
        scoring: (scoreRes.ok ? await scoreRes.json() : null) as ScoringReportType | null,
        recommendations: (recRes.ok
          ? await recRes.json()
          : null) as RecommendationsReportType | null,
      };
    },
    [authToken]
  );

  return {
    items,
    batches,
    loading,
    error,
    fetchInventoryAndBatches,
    fetchItemDetails,
  };
}
