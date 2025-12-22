import { supabase } from '@/integrations/supabase/client';

export interface AmazonProduct {
  asin: string;
  title: string;
  imageUrl: string;
  detailPageUrl: string;
  price: string;
  features: string[];
  isPrime: boolean;
}

interface AmazonSearchResponse {
  success: boolean;
  products?: AmazonProduct[];
  error?: string;
}

export async function searchAmazonProducts(query: string, itemCount = 10): Promise<AmazonSearchResponse> {
  const { data, error } = await supabase.functions.invoke('amazon-search', {
    body: { query, itemCount },
  });

  if (error) {
    console.error('Error calling amazon-search:', error);
    return { success: false, error: error.message };
  }

  return data;
}
