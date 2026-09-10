export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: {
      workspaces: {
        Row: {
          id: string;
          name: string;
          created_by: string;
          created_at: string;
        };
        Insert: {
          id?: string;
          name: string;
          created_by: string;
          created_at?: string;
        };
        Update: {
          id?: string;
          name?: string;
          created_by?: string;
          created_at?: string;
        };
        Relationships: [];
      };
      workspace_members: {
        Row: {
          workspace_id: string;
          user_id: string;
          role: "owner" | "admin" | "member";
          created_at: string;
        };
        Insert: {
          workspace_id: string;
          user_id: string;
          role?: "owner" | "admin" | "member";
          created_at?: string;
        };
        Update: {
          workspace_id?: string;
          user_id?: string;
          role?: "owner" | "admin" | "member";
          created_at?: string;
        };
        Relationships: [];
      };
      accounts: {
        Row: {
          id: string;
          workspace_id: string;
          company_name: string;
          website: string | null;
          linkedin_url: string | null;
          industry: string | null;
          employee_count: number | null;
          funding_stage: string | null;
          funding_total: number | null;
          headquarters: string | null;
          description: string | null;
          technologies: string[];
          estimated_gtm_complexity: number | null;
          estimated_technical_sales_motion: number | null;
          account_fit_score: number | null;
          account_tier: "Tier 1" | "Tier 2" | "Tier 3" | null;
          account_status:
            | "Researching"
            | "Target"
            | "Active"
            | "Engaged"
            | "Opportunity"
            | "Customer"
            | "Disqualified";
          research_summary: string | null;
          source: string | null;
          external_id: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          company_name: string;
          website?: string | null;
          linkedin_url?: string | null;
          industry?: string | null;
          employee_count?: number | null;
          funding_stage?: string | null;
          funding_total?: number | null;
          headquarters?: string | null;
          description?: string | null;
          technologies?: string[];
          estimated_gtm_complexity?: number | null;
          estimated_technical_sales_motion?: number | null;
          account_fit_score?: number | null;
          account_tier?: "Tier 1" | "Tier 2" | "Tier 3" | null;
          account_status?: Database["public"]["Tables"]["accounts"]["Row"]["account_status"];
          research_summary?: string | null;
          source?: string | null;
          external_id?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["accounts"]["Insert"]>;
        Relationships: [];
      };
      contacts: {
        Row: {
          id: string;
          workspace_id: string;
          account_id: string;
          first_name: string | null;
          last_name: string | null;
          full_name: string;
          title: string | null;
          linkedin_url: string | null;
          email: string | null;
          location: string | null;
          timezone: string | null;
          persona: string | null;
          messaging_persona: "presales" | "deployment" | "business_leadership" | null;
          messaging_persona_source: "ai" | "manual" | null;
          messaging_persona_overridden_by: string | null;
          messaging_persona_overridden_at: string | null;
          personalization_signal_type: string | null;
          personalization_signal_text: string | null;
          personalization_signal_source: string | null;
          personalization_signal_source_date: string | null;
          personalized_hook: string | null;
          personalization_confidence: "HIGH" | "MEDIUM" | "LOW" | null;
          personalization_updated_at: string | null;
          seniority: string | null;
          persona_fit_score: number | null;
          signal_score: number | null;
          relationship_score: number | null;
          overall_score: number | null;
          personalization_hook: string | null;
          contact_status:
            | "Recommended"
            | "Researching"
            | "LinkedIn Request Ready"
            | "LinkedIn Request Sent"
            | "LinkedIn Accepted"
            | "Message Ready"
            | "Message Sent"
            | "Replied"
            | "Call Scheduled"
            | "Call Completed"
            | "Follow-up"
            | "Opportunity"
            | "Closed"
            | "Not Interested"
            | "Do Not Contact";
          source: string | null;
          external_id: string | null;
          last_contacted_at: string | null;
          next_follow_up_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          account_id: string;
          first_name?: string | null;
          last_name?: string | null;
          full_name: string;
          title?: string | null;
          linkedin_url?: string | null;
          email?: string | null;
          location?: string | null;
          timezone?: string | null;
          persona?: string | null;
          messaging_persona?: "presales" | "deployment" | "business_leadership" | null;
          messaging_persona_source?: "ai" | "manual" | null;
          messaging_persona_overridden_by?: string | null;
          messaging_persona_overridden_at?: string | null;
          personalization_signal_type?: string | null;
          personalization_signal_text?: string | null;
          personalization_signal_source?: string | null;
          personalization_signal_source_date?: string | null;
          personalized_hook?: string | null;
          personalization_confidence?: "HIGH" | "MEDIUM" | "LOW" | null;
          personalization_updated_at?: string | null;
          seniority?: string | null;
          persona_fit_score?: number | null;
          signal_score?: number | null;
          relationship_score?: number | null;
          overall_score?: number | null;
          personalization_hook?: string | null;
          contact_status?: Database["public"]["Tables"]["contacts"]["Row"]["contact_status"];
          source?: string | null;
          external_id?: string | null;
          last_contacted_at?: string | null;
          next_follow_up_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contacts"]["Insert"]>;
        Relationships: [];
      };
      campaigns: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          persona: string | null;
          thesis: string | null;
          messaging_angle: string | null;
          status: "draft" | "active" | "paused" | "completed";
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name: string;
          persona?: string | null;
          thesis?: string | null;
          messaging_angle?: string | null;
          status?: "draft" | "active" | "paused" | "completed";
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["campaigns"]["Insert"]>;
        Relationships: [];
      };
      campaign_contacts: {
        Row: {
          campaign_id: string;
          contact_id: string;
          added_at: string;
        };
        Insert: {
          campaign_id: string;
          contact_id: string;
          added_at?: string;
        };
        Update: {
          campaign_id?: string;
          contact_id?: string;
          added_at?: string;
        };
        Relationships: [];
      };
      research_signals: {
        Row: {
          id: string;
          workspace_id: string;
          account_id: string | null;
          contact_id: string | null;
          signal_type: string;
          title: string;
          summary: string | null;
          source_url: string | null;
          source_date: string | null;
          strength: number | null;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          account_id?: string | null;
          contact_id?: string | null;
          signal_type: string;
          title: string;
          summary?: string | null;
          source_url?: string | null;
          source_date?: string | null;
          strength?: number | null;
          metadata?: Json;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["research_signals"]["Insert"]>;
        Relationships: [];
      };
      message_drafts: {
        Row: {
          id: string;
          workspace_id: string;
          contact_id: string;
          sender_user_id: string | null;
          campaign_id: string | null;
          channel: "LinkedIn Connection" | "LinkedIn DM" | "Email" | "Follow-up";
          subject: string | null;
          generated_message: string;
          edited_message: string | null;
          personalization_used: string | null;
          value_prop_used: string | null;
          cta_used: string | null;
          messaging_persona: "presales" | "deployment" | "business_leadership" | null;
          template_version: string | null;
          signal_type: string | null;
          signal_text: string | null;
          signal_source: string | null;
          signal_source_date: string | null;
          personalized_hook: string | null;
          personalization_confidence: "HIGH" | "MEDIUM" | "LOW" | null;
          message_manually_edited: boolean;
          model: string | null;
          prompt_version: string | null;
          approved_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          contact_id: string;
          sender_user_id?: string | null;
          campaign_id?: string | null;
          channel: "LinkedIn Connection" | "LinkedIn DM" | "Email" | "Follow-up";
          subject?: string | null;
          generated_message: string;
          edited_message?: string | null;
          personalization_used?: string | null;
          value_prop_used?: string | null;
          cta_used?: string | null;
          messaging_persona?: "presales" | "deployment" | "business_leadership" | null;
          template_version?: string | null;
          signal_type?: string | null;
          signal_text?: string | null;
          signal_source?: string | null;
          signal_source_date?: string | null;
          personalized_hook?: string | null;
          personalization_confidence?: "HIGH" | "MEDIUM" | "LOW" | null;
          message_manually_edited?: boolean;
          model?: string | null;
          prompt_version?: string | null;
          approved_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["message_drafts"]["Insert"]>;
        Relationships: [];
      };
      workspace_message_templates: {
        Row: {
          id: string;
          workspace_id: string;
          sender_user_id: string;
          persona: "presales" | "deployment" | "business_leadership";
          version: number;
          body_template: string;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          sender_user_id: string;
          persona: "presales" | "deployment" | "business_leadership";
          version?: number;
          body_template: string;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["workspace_message_templates"]["Insert"]>;
        Relationships: [];
      };
      touchpoints: {
        Row: {
          id: string;
          workspace_id: string;
          contact_id: string;
          sender_user_id: string | null;
          message_draft_id: string | null;
          channel:
            | "LinkedIn Connection"
            | "LinkedIn DM"
            | "Email"
            | "Referral"
            | "Other";
          message: string | null;
          touch_number: number;
          sent_at: string | null;
          response: string | null;
          response_sentiment: "positive" | "neutral" | "negative" | null;
          outcome:
            | "No Response"
            | "Accepted"
            | "Positive Reply"
            | "Neutral Reply"
            | "Negative Reply"
            | "Meeting"
            | "Closed"
            | null;
          next_follow_up_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          contact_id: string;
          sender_user_id?: string | null;
          message_draft_id?: string | null;
          channel: Database["public"]["Tables"]["touchpoints"]["Row"]["channel"];
          message?: string | null;
          touch_number?: number;
          sent_at?: string | null;
          response?: string | null;
          response_sentiment?: "positive" | "neutral" | "negative" | null;
          outcome?: Database["public"]["Tables"]["touchpoints"]["Row"]["outcome"];
          next_follow_up_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["touchpoints"]["Insert"]>;
        Relationships: [];
      };
      tasks: {
        Row: {
          id: string;
          workspace_id: string;
          contact_id: string | null;
          account_id: string | null;
          assigned_user_id: string | null;
          task_type:
            | "new_outreach"
            | "follow_up"
            | "reply"
            | "research"
            | "meeting"
            | "post_call"
            | "other";
          title: string;
          due_at: string | null;
          priority: number;
          status: "open" | "completed" | "dismissed";
          metadata: Json;
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          contact_id?: string | null;
          account_id?: string | null;
          assigned_user_id?: string | null;
          task_type: Database["public"]["Tables"]["tasks"]["Row"]["task_type"];
          title: string;
          due_at?: string | null;
          priority?: number;
          status?: "open" | "completed" | "dismissed";
          metadata?: Json;
          completed_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["tasks"]["Insert"]>;
        Relationships: [];
      };
      icp_profiles: {
        Row: {
          id: string;
          workspace_id: string;
          name: string;
          description: string;
          target_personas: string[];
          filters: Json;
          is_active: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          name?: string;
          description: string;
          target_personas?: string[];
          filters?: Json;
          is_active?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["icp_profiles"]["Insert"]>;
        Relationships: [];
      };
      linkedin_acceptance_events: {
        Row: {
          id: string;
          workspace_id: string;
          fingerprint: string;
          sender: string | null;
          subject: string | null;
          message_excerpt: string | null;
          status: "needs_review" | "auto_matched" | "manually_matched" | "dismissed";
          matched_contact_id: string | null;
          candidate_contact_ids: string[];
          match_confidence: number | null;
          received_at: string;
          processed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          fingerprint: string;
          sender?: string | null;
          subject?: string | null;
          message_excerpt?: string | null;
          status?: "needs_review" | "auto_matched" | "manually_matched" | "dismissed";
          matched_contact_id?: string | null;
          candidate_contact_ids?: string[];
          match_confidence?: number | null;
          received_at?: string;
          processed_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["linkedin_acceptance_events"]["Insert"]>;
        Relationships: [];
      };
      workspace_sender_profiles: {
        Row: {
          workspace_id: string;
          user_id: string;
          display_name: string;
          crm_status_header: string | null;
          enabled: boolean;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          workspace_id: string;
          user_id: string;
          display_name: string;
          crm_status_header?: string | null;
          enabled?: boolean;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["workspace_sender_profiles"]["Insert"]>;
        Relationships: [];
      };
      contact_outreach_states: {
        Row: {
          id: string;
          workspace_id: string;
          contact_id: string;
          sender_user_id: string;
          status:
            | "LinkedIn Request Ready"
            | "LinkedIn Request Sent"
            | "LinkedIn Accepted"
            | "Message Ready"
            | "Message Sent"
            | "Replied"
            | "Call Scheduled"
            | "Call Completed"
            | "Follow-up"
            | "Opportunity"
            | "Closed"
            | "Not Interested"
            | "Do Not Contact"
            | "Suppressed";
          is_relationship_owner: boolean;
          request_sent_at: string | null;
          accepted_at: string | null;
          last_contacted_at: string | null;
          next_follow_up_at: string | null;
          suppressed_at: string | null;
          suppressed_reason: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          contact_id: string;
          sender_user_id: string;
          status?: Database["public"]["Tables"]["contact_outreach_states"]["Row"]["status"];
          is_relationship_owner?: boolean;
          request_sent_at?: string | null;
          accepted_at?: string | null;
          last_contacted_at?: string | null;
          next_follow_up_at?: string | null;
          suppressed_at?: string | null;
          suppressed_reason?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["contact_outreach_states"]["Insert"]>;
        Relationships: [];
      };
      relationship_events: {
        Row: {
          id: string;
          workspace_id: string;
          contact_id: string;
          actor_user_id: string | null;
          owner_user_id: string | null;
          event_type: string;
          source: string;
          idempotency_key: string;
          occurred_at: string;
          payload: Json;
          state_before: string | null;
          state_after: string | null;
          next_action_title: string | null;
          next_action_due_at: string | null;
          processed_at: string | null;
          processing_error: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          contact_id: string;
          actor_user_id?: string | null;
          owner_user_id?: string | null;
          event_type: string;
          source?: string;
          idempotency_key: string;
          occurred_at?: string;
          payload?: Json;
          state_before?: string | null;
          state_after?: string | null;
          next_action_title?: string | null;
          next_action_due_at?: string | null;
          processed_at?: string | null;
          processing_error?: string | null;
          created_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["relationship_events"]["Insert"]>;
        Relationships: [];
      };
      meetings: {
        Row: {
          id: string;
          workspace_id: string;
          contact_id: string;
          account_id: string;
          owner_user_id: string | null;
          scheduled_at: string;
          status: "scheduled" | "completed" | "cancelled" | "no_show";
          meeting_url: string | null;
          notes: string | null;
          summary: string | null;
          next_step: string | null;
          completed_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          workspace_id: string;
          contact_id: string;
          account_id: string;
          owner_user_id?: string | null;
          scheduled_at: string;
          status?: "scheduled" | "completed" | "cancelled" | "no_show";
          meeting_url?: string | null;
          notes?: string | null;
          summary?: string | null;
          next_step?: string | null;
          completed_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database["public"]["Tables"]["meetings"]["Insert"]>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_workspace_member: {
        Args: { target_workspace: string };
        Returns: boolean;
      };
      claim_contact_relationship: {
        Args: {
          p_workspace_id: string;
          p_contact_id: string;
          p_sender_user_id: string;
        };
        Returns: { claimed: boolean; owner_user_id: string }[];
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

export type Tables<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Row"];

export type TablesInsert<T extends keyof Database["public"]["Tables"]> =
  Database["public"]["Tables"][T]["Insert"];
