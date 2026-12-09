import { createServerFn } from '@tanstack/react-start';
import { z } from 'zod';
import { createSupabaseServerClient } from '#/lib/supabase.server';
import { historicIssuerLabel } from '#/server/routing';

export interface TrackingStage {
  step: number;
  label: string;
  description: string;
  state: 'completed' | 'current' | 'upcoming' | 'rejected';
  timestamp?: string;
}

export interface DocumentTrackingResult {
  found: boolean;
  request?: {
    id: string;
    control_number: string;
    document_type: string;
    document_title: string;
    barangay: string | null;
    barangay_id: string | null;
    barangay_name: string;
    issuer_label: string;
    status: 'pending' | 'in_review' | 'ready' | 'completed' | 'rejected';
    status_label: string;
    created_at: string;
    updated_at: string;
    timeline: TrackingStage[];
    hall_info: {
      address: string;
      hours: string;
      contact: string;
    };
  };
  error?: string;
}

const DOCUMENT_TITLES: Record<string, string> = {
  barangay_clearance: 'Barangay Clearance',
  barangay_id: 'Barangay Resident ID',
  certificate_of_residency: 'Certificate of Residency',
  certificate_of_indigency: 'Certificate of Indigency',
  business_permit: 'Barangay Business Clearance',
  other: 'Barangay Certification',
};

export const trackDocumentRequest = createServerFn({ method: 'POST' })
  .validator((data: unknown) =>
    z
      .object({
        referenceCode: z.string().trim().min(1, 'Please enter a reference code or Request ID'),
      })
      .parse(data)
  )
  .handler(async ({ data }): Promise<DocumentTrackingResult> => {
    try {
      const supabase = createSupabaseServerClient();
      const code = data.referenceCode.trim();

      // 1. Try secure RPC function (runs under SECURITY DEFINER, works seamlessly for anonymous tracking)
      const { data: rpcRows, error: rpcError } = await supabase.rpc('get_verified_document', {
        lookup_code: code,
      });

      const records: any[] =
        !rpcError && Array.isArray(rpcRows) && rpcRows.length > 0 ? rpcRows : [];

      if (!records || records.length === 0) {
        return {
          found: false,
          error: `No document request found for reference code "${code}". Please check your tracking number (e.g., BD1-8F3A29D1, BD2-4E90B17A, or request ID).`,
        };
      }

      const req = records[0];
      const issuerLabel = historicIssuerLabel(req.issuer_verified ? req.barangay : null, req.issuer_verified ? req.barangay_name : null);
      const ctrlNo = req.control_number || req.id;
      const docTitle = DOCUMENT_TITLES[req.document_type] || req.document_type.replace(/_/g, ' ').toUpperCase();

      let statusLabel = 'Submitted';
      if (req.status === 'in_review') statusLabel = 'Under Review';
      else if (req.status === 'ready') statusLabel = 'Ready for Pickup';
      else if (req.status === 'completed') statusLabel = 'Issued / Completed';
      else if (req.status === 'rejected') statusLabel = 'Requires Attention';

      // Construct lifecycle timeline
      const timeline: TrackingStage[] = [
        {
          step: 1,
          label: 'Request Submitted',
          description: 'Document request logged in the barangay registry.',
          state: 'completed',
          timestamp: req.created_at,
        },
        {
          step: 2,
          label: 'Secretary Verification',
          description: 'Records and resident eligibility review.',
          state:
            req.status === 'rejected'
              ? 'rejected'
              : req.status === 'pending'
                ? 'current'
                : 'completed',
          timestamp: req.status !== 'pending' ? req.updated_at : undefined,
        },
        {
          step: 3,
          label: 'Barangay Captain Sign-off',
          description: 'Executive clearance and security QR seal generation.',
          state:
            req.status === 'rejected'
              ? 'rejected'
              : req.status === 'pending'
                ? 'upcoming'
                : req.status === 'in_review'
                  ? 'current'
                  : 'completed',
          timestamp: ['ready', 'completed'].includes(req.status) ? req.updated_at : undefined,
        },
        {
          step: 4,
          label: req.status === 'completed' ? 'Claimed / Completed' : 'Ready for Pickup',
          description:
            req.status === 'completed'
              ? 'Certificate claimed by resident.'
              : 'Available at the Barangay Hall Operations Desk.',
          state:
            req.status === 'rejected'
              ? 'rejected'
              : req.status === 'completed'
                ? 'completed'
                : req.status === 'ready'
                  ? 'current'
                  : 'upcoming',
          timestamp: req.status === 'completed' ? req.updated_at : undefined,
        },
      ];

      const hallInfo = {
        address: req.issuer_verified && req.barangay_name
          ? `${req.barangay_name} Hall, Indang, Cavite`
          : 'Issuing barangay hall not verified',
        hours: 'Monday – Friday: 8:00 AM – 5:00 PM',
        contact: 'Use the issuing barangay hall listed on the document',
      };

      return {
        found: true,
        request: {
          id: req.id,
          control_number: ctrlNo,
          document_type: req.document_type,
          document_title: docTitle,
          barangay: req.barangay ?? null,
          barangay_id: req.barangay_id ?? null,
          barangay_name: issuerLabel,
          issuer_label: issuerLabel,
          status: req.status,
          status_label: statusLabel,
          created_at: req.created_at,
          updated_at: req.updated_at,
          timeline,
          hall_info: hallInfo,
        },
      };
    } catch (err) {
      console.error('Error in trackDocumentRequest:', err);
      return { found: false, error: (err as Error).message };
    }
  });
