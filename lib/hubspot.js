import dotenv from 'dotenv';

// Ensure environment variables are loaded
dotenv.config();

/**
 * Dynamically retrieves and cleans the HubSpot token from process.env on every request.
 * Supports fallback variable names (HUBSPOT_PRIVATE_APP_TOKEN, HUBSPOT_ACCESS_TOKEN, HUBSPOT_TOKEN, HUBSPOT_API_KEY).
 */
export function getHubSpotToken() {
  const rawToken = 
    process.env.HUBSPOT_PRIVATE_APP_TOKEN ||
    process.env.HUBSPOT_ACCESS_TOKEN ||
    process.env.HUBSPOT_TOKEN ||
    process.env.HUBSPOT_API_KEY ||
    process.env.VITE_HUBSPOT_PRIVATE_APP_TOKEN;

  if (!rawToken) {
    return null;
  }

  // Trim whitespace, quotes, or trailing carriage returns
  const cleanedToken = rawToken.trim().replace(/^["']|["']$/g, '');
  return cleanedToken || null;
}

export const MISSING_TOKEN_ERROR = 
  'HubSpot token is not configured in environment variables. Please set HUBSPOT_PRIVATE_APP_TOKEN in your .env or host configuration.';

/**
 * Fetches recently created portal records from HubSpot via strongly-consistent batch/read
 * when HubSpot's Search API index has not yet indexed them (eliminating temporary disappearance after create).
 */
export async function fetchMissingRecentHubSpotObjects(
  token,
  objectType,
  singularType,
  properties,
  existingResults = [],
  sourcesMap = {},
  maxAgeMs = 5 * 60 * 1000
) {
  if (!token || !sourcesMap) return [];
  const now = Date.now();
  const existingIds = new Set((existingResults || []).map(r => String(r.id)));
  const missingIds = [];

  for (const [id, info] of Object.entries(sourcesMap)) {
    if (!info || info.object_type !== singularType) continue;
    if (existingIds.has(String(id))) continue;
    const createdMs = info.created_at ? new Date(info.created_at).getTime() : 0;
    if (createdMs && (now - createdMs) <= maxAgeMs) {
      missingIds.push(String(id));
    }
  }

  if (missingIds.length === 0) return [];

  try {
    const res = await fetch(`https://api.hubapi.com/crm/v3/objects/${objectType}/batch/read`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: missingIds.slice(0, 50).map(id => ({ id })),
        properties,
      }),
    });
    if (!res.ok) return [];
    const data = await res.json();
    return (data.results || []).filter(r => !r.archived);
  } catch (err) {
    console.warn(`⚠️ [HubSpot] Recent batch-read fallback failed for ${objectType}:`, err.message);
    return [];
  }
}
