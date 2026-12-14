export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      ai_settings: {
        Row: {
          claude_api_key: string | null
          created_at: string
          deepseek_api_key: string | null
          default_claude_model: string | null
          default_deepseek_model: string | null
          default_mistral_model: string | null
          default_openai_model: string | null
          default_provider: string | null
          id: string
          mistral_api_key: string | null
          openai_api_keys: string[]
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          claude_api_key?: string | null
          created_at?: string
          deepseek_api_key?: string | null
          default_claude_model?: string | null
          default_deepseek_model?: string | null
          default_mistral_model?: string | null
          default_openai_model?: string | null
          default_provider?: string | null
          id?: string
          mistral_api_key?: string | null
          openai_api_keys?: string[]
          updated_at?: string
          user_id: string
        }
        Update: {
          claude_api_key?: string | null
          created_at?: string
          deepseek_api_key?: string | null
          default_claude_model?: string | null
          default_deepseek_model?: string | null
          default_mistral_model?: string | null
          default_openai_model?: string | null
          default_provider?: string | null
          id?: string
          mistral_api_key?: string | null
          openai_api_keys?: string[]
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      bio_facts: {
        Row: {
          created_at: string
          field: string
          id: string
          source: string | null
          subject_key: string
          subject_name: string
          updated_at: string
          value: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          field: string
          id?: string
          source?: string | null
          subject_key: string
          subject_name: string
          updated_at?: string
          value: string
        }
        Update: {
          created_at?: string
          field?: string
          id?: string
          source?: string | null
          subject_key?: string
          subject_name?: string
          updated_at?: string
          value?: string
        }
        Relationships: []
      }
      blockify_jobs: {
        Row: {
          blocks_after: number
          blocks_before: number
          converted_count: number
          created_at: string
          current_activity: string | null
          current_page: number
          dry_run: boolean
          error: string | null
          failed_count: number
          failed_posts: NonNullable<Json>
          id: string
          processed_count: number
          site_id: string
          skipped_count: number
          status: string
          total_count: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          blocks_after?: number
          blocks_before?: number
          converted_count?: number
          created_at?: string
          current_activity?: string | null
          current_page?: number
          dry_run?: boolean
          error?: string | null
          failed_count?: number
          failed_posts?: NonNullable<Json>
          id?: string
          processed_count?: number
          site_id: string
          skipped_count?: number
          status?: string
          total_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          blocks_after?: number
          blocks_before?: number
          converted_count?: number
          created_at?: string
          current_activity?: string | null
          current_page?: number
          dry_run?: boolean
          error?: string | null
          failed_count?: number
          failed_posts?: NonNullable<Json>
          id?: string
          processed_count?: number
          site_id?: string
          skipped_count?: number
          status?: string
          total_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "blockify_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      bulk_generation_jobs: {
        Row: {
          ai_calls_count: number
          ai_model: string | null
          ai_provider: string | null
          auto_publish: boolean
          batch_phase: string | null
          completed_posts: NonNullable<Json>
          completion_tokens: number
          created_at: string
          current_activity: string | null
          current_index: number
          error: string | null
          facts_model: string | null
          failed_posts: NonNullable<Json>
          heartbeat_at: string | null
          id: string
          lease_expires_at: string | null
          prioritize_creator: boolean
          prompt_tokens: number
          publish_private: boolean
          recipe_card_model: string | null
          recovery_count: number
          schedule_first_immediate: boolean | null
          schedule_interval_hours: number | null
          schedule_interval_minutes: number
          schedule_start_at: string | null
          site_id: string | null
          skip_duplicate_check: boolean
          status: string
          style_color: string | null
          style_font: string | null
          template_id: string
          topics: NonNullable<Json>
          total_count: number
          total_tokens: number
          transient_retries: number
          updated_at: string
          use_batch: boolean
          use_research: boolean
          user_id: string
          worker_attempt: number
          worker_token: string | null
        }
        ComputedFields: never
        Insert: {
          ai_calls_count?: number
          ai_model?: string | null
          ai_provider?: string | null
          auto_publish?: boolean
          batch_phase?: string | null
          completed_posts?: NonNullable<Json>
          completion_tokens?: number
          created_at?: string
          current_activity?: string | null
          current_index?: number
          error?: string | null
          facts_model?: string | null
          failed_posts?: NonNullable<Json>
          heartbeat_at?: string | null
          id?: string
          lease_expires_at?: string | null
          prioritize_creator?: boolean
          prompt_tokens?: number
          publish_private?: boolean
          recipe_card_model?: string | null
          recovery_count?: number
          schedule_first_immediate?: boolean | null
          schedule_interval_hours?: number | null
          schedule_interval_minutes?: number
          schedule_start_at?: string | null
          site_id?: string | null
          skip_duplicate_check?: boolean
          status?: string
          style_color?: string | null
          style_font?: string | null
          template_id: string
          topics?: NonNullable<Json>
          total_count?: number
          total_tokens?: number
          transient_retries?: number
          updated_at?: string
          use_batch?: boolean
          use_research?: boolean
          user_id: string
          worker_attempt?: number
          worker_token?: string | null
        }
        Update: {
          ai_calls_count?: number
          ai_model?: string | null
          ai_provider?: string | null
          auto_publish?: boolean
          batch_phase?: string | null
          completed_posts?: NonNullable<Json>
          completion_tokens?: number
          created_at?: string
          current_activity?: string | null
          current_index?: number
          error?: string | null
          facts_model?: string | null
          failed_posts?: NonNullable<Json>
          heartbeat_at?: string | null
          id?: string
          lease_expires_at?: string | null
          prioritize_creator?: boolean
          prompt_tokens?: number
          publish_private?: boolean
          recipe_card_model?: string | null
          recovery_count?: number
          schedule_first_immediate?: boolean | null
          schedule_interval_hours?: number | null
          schedule_interval_minutes?: number
          schedule_start_at?: string | null
          site_id?: string | null
          skip_duplicate_check?: boolean
          status?: string
          style_color?: string | null
          style_font?: string | null
          template_id?: string
          topics?: NonNullable<Json>
          total_count?: number
          total_tokens?: number
          transient_retries?: number
          updated_at?: string
          use_batch?: boolean
          use_research?: boolean
          user_id?: string
          worker_attempt?: number
          worker_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "bulk_generation_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      cleanup_jobs: {
        Row: {
          created_at: string
          current_page: number
          error: string | null
          failed_count: number
          failed_posts: NonNullable<Json>
          freed_bytes: number
          id: string
          migrated_count: number
          processed_count: number
          site_id: string
          skipped_count: number
          status: string
          total_count: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_page?: number
          error?: string | null
          failed_count?: number
          failed_posts?: NonNullable<Json>
          freed_bytes?: number
          id?: string
          migrated_count?: number
          processed_count?: number
          site_id: string
          skipped_count?: number
          status?: string
          total_count?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_page?: number
          error?: string | null
          failed_count?: number
          failed_posts?: NonNullable<Json>
          freed_bytes?: number
          id?: string
          migrated_count?: number
          processed_count?: number
          site_id?: string
          skipped_count?: number
          status?: string
          total_count?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      content_audit_findings: {
        Row: {
          body_chars: number | null
          confidence: string
          created_at: string
          evidence: string | null
          grounding_ratio: number | null
          id: string
          job_id: string
          missing: string | null
          post_status: string | null
          post_url: string | null
          research_score: number | null
          site_id: string
          slug: string
          title: string | null
          verdict: string
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          body_chars?: number | null
          confidence?: string
          created_at?: string
          evidence?: string | null
          grounding_ratio?: number | null
          id?: string
          job_id: string
          missing?: string | null
          post_status?: string | null
          post_url?: string | null
          research_score?: number | null
          site_id: string
          slug: string
          title?: string | null
          verdict: string
          wp_post_id?: number | null
        }
        Update: {
          body_chars?: number | null
          confidence?: string
          created_at?: string
          evidence?: string | null
          grounding_ratio?: number | null
          id?: string
          job_id?: string
          missing?: string | null
          post_status?: string | null
          post_url?: string | null
          research_score?: number | null
          site_id?: string
          slug?: string
          title?: string | null
          verdict?: string
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "content_audit_findings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "content_audit_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "content_audit_findings_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      content_audit_jobs: {
        Row: {
          created_at: string
          error: string | null
          findings_count: number
          heartbeat_at: string | null
          id: string
          last_slug: string | null
          lease_expires_at: string | null
          processed_posts: number
          searches_used: number
          site_id: string
          stage: string
          status: string
          total_posts: number
          updated_at: string
          user_id: string
          worker_token: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          findings_count?: number
          heartbeat_at?: string | null
          id?: string
          last_slug?: string | null
          lease_expires_at?: string | null
          processed_posts?: number
          searches_used?: number
          site_id: string
          stage?: string
          status?: string
          total_posts?: number
          updated_at?: string
          user_id: string
          worker_token?: string | null
        }
        Update: {
          created_at?: string
          error?: string | null
          findings_count?: number
          heartbeat_at?: string | null
          id?: string
          last_slug?: string | null
          lease_expires_at?: string | null
          processed_posts?: number
          searches_used?: number
          site_id?: string
          stage?: string
          status?: string
          total_posts?: number
          updated_at?: string
          user_id?: string
          worker_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "content_audit_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      content_audit_posts: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          done_at: string | null
          idx: number
          job_id: string
          slug: string
          status: string | null
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          done_at?: string | null
          idx: number
          job_id: string
          slug: string
          status?: string | null
          wp_post_id?: number | null
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          done_at?: string | null
          idx?: number
          job_id?: string
          slug?: string
          status?: string | null
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "content_audit_posts_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "content_audit_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      content_templates: {
        Row: {
          conclusion_prompt: string | null
          content_prompt: string | null
          created_at: string
          custom_top_image_url: string | null
          description: string | null
          font_family: string | null
          heading_prompt: string | null
          id: string
          include_affiliate_links: boolean | null
          include_images: boolean | null
          intro_prompt: string | null
          is_default: boolean | null
          item_count: number | null
          joke_prompt: string | null
          name: string
          product_prompt: string | null
          recipe_prompt: string | null
          rewrite_prompt: string | null
          rss_feeds: Json | null
          section_1_prompt: string | null
          section_2_prompt: string | null
          theme_color: string | null
          tone: string | null
          type: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          conclusion_prompt?: string | null
          content_prompt?: string | null
          created_at?: string
          custom_top_image_url?: string | null
          description?: string | null
          font_family?: string | null
          heading_prompt?: string | null
          id?: string
          include_affiliate_links?: boolean | null
          include_images?: boolean | null
          intro_prompt?: string | null
          is_default?: boolean | null
          item_count?: number | null
          joke_prompt?: string | null
          name: string
          product_prompt?: string | null
          recipe_prompt?: string | null
          rewrite_prompt?: string | null
          rss_feeds?: Json | null
          section_1_prompt?: string | null
          section_2_prompt?: string | null
          theme_color?: string | null
          tone?: string | null
          type: string
          updated_at?: string
          user_id: string
        }
        Update: {
          conclusion_prompt?: string | null
          content_prompt?: string | null
          created_at?: string
          custom_top_image_url?: string | null
          description?: string | null
          font_family?: string | null
          heading_prompt?: string | null
          id?: string
          include_affiliate_links?: boolean | null
          include_images?: boolean | null
          intro_prompt?: string | null
          is_default?: boolean | null
          item_count?: number | null
          joke_prompt?: string | null
          name?: string
          product_prompt?: string | null
          recipe_prompt?: string | null
          rewrite_prompt?: string | null
          rss_feeds?: Json | null
          section_1_prompt?: string | null
          section_2_prompt?: string | null
          theme_color?: string | null
          tone?: string | null
          type?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      creator_campaign_products: {
        Row: {
          active: boolean
          affiliate_url: string
          asin: string
          audience_tags: string[]
          campaign_id: string
          category: string
          commission_pct: number | null
          created_at: string
          ends_at: string | null
          features: string[]
          id: string
          image_url: string
          keywords: string[]
          last_fetched_at: string | null
          last_used_at: string | null
          price: string
          tagged_at: string | null
          tags_source: string
          title: string
          use_count: number
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          affiliate_url?: string
          asin: string
          audience_tags?: string[]
          campaign_id: string
          category?: string
          commission_pct?: number | null
          created_at?: string
          ends_at?: string | null
          features?: string[]
          id?: string
          image_url?: string
          keywords?: string[]
          last_fetched_at?: string | null
          last_used_at?: string | null
          price?: string
          tagged_at?: string | null
          tags_source?: string
          title?: string
          use_count?: number
        }
        Update: {
          active?: boolean
          affiliate_url?: string
          asin?: string
          audience_tags?: string[]
          campaign_id?: string
          category?: string
          commission_pct?: number | null
          created_at?: string
          ends_at?: string | null
          features?: string[]
          id?: string
          image_url?: string
          keywords?: string[]
          last_fetched_at?: string | null
          last_used_at?: string | null
          price?: string
          tagged_at?: string | null
          tags_source?: string
          title?: string
          use_count?: number
        }
        Relationships: [
          {
            foreignKeyName: "creator_campaign_products_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "creator_campaigns"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_campaigns: {
        Row: {
          archived: boolean
          brand: string
          commission_pct: number
          created_at: string
          ends_at: string
          id: string
          name: string
          notes: string
          site_ids: string[]
          starts_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          archived?: boolean
          brand?: string
          commission_pct?: number
          created_at?: string
          ends_at: string
          id?: string
          name: string
          notes?: string
          site_ids?: string[]
          starts_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          archived?: boolean
          brand?: string
          commission_pct?: number
          created_at?: string
          ends_at?: string
          id?: string
          name?: string
          notes?: string
          site_ids?: string[]
          starts_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      creator_post_insertions: {
        Row: {
          created_at: string
          error: string | null
          id: string
          original_content: string
          original_meta: NonNullable<Json>
          post_id: string | null
          post_url: string
          product_id: string | null
          site_id: string
          status: string
          title: string
          updated_at: string
          updated_content: string | null
          user_id: string
          wp_post_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          id?: string
          original_content: string
          original_meta: NonNullable<Json>
          post_id?: string | null
          post_url: string
          product_id?: string | null
          site_id: string
          status?: string
          title: string
          updated_at?: string
          updated_content?: string | null
          user_id: string
          wp_post_id: number
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: string
          original_content?: string
          original_meta?: NonNullable<Json>
          post_id?: string | null
          post_url?: string
          product_id?: string | null
          site_id?: string
          status?: string
          title?: string
          updated_at?: string
          updated_content?: string | null
          user_id?: string
          wp_post_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "creator_post_insertions_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_post_insertions_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "creator_campaign_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_post_insertions_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      creator_product_uses: {
        Row: {
          created_at: string
          post_id: string
          product_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          post_id: string
          product_id: string
        }
        Update: {
          created_at?: string
          post_id?: string
          product_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "creator_product_uses_post_id_fkey"
            columns: ["post_id"]
            isOneToOne: false
            referencedRelation: "posts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "creator_product_uses_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "creator_campaign_products"
            referencedColumns: ["id"]
          },
        ]
      }
      image_vision_verdicts: {
        Row: {
          cache_key: string
          created_at: string
          id: string
          image_url: string
          model: string | null
          ok: boolean
          reason: string | null
          subject_key: string
        }
        ComputedFields: never
        Insert: {
          cache_key: string
          created_at?: string
          id?: string
          image_url: string
          model?: string | null
          ok: boolean
          reason?: string | null
          subject_key: string
        }
        Update: {
          cache_key?: string
          created_at?: string
          id?: string
          image_url?: string
          model?: string | null
          ok?: boolean
          reason?: string | null
          subject_key?: string
        }
        Relationships: []
      }
      mistral_batch_jobs: {
        Row: {
          bulk_job_id: string
          created_at: string
          error: string | null
          id: string
          mistral_batch_id: string | null
          mistral_file_id: string | null
          model: string | null
          repair_batch_id: string | null
          repair_file_id: string | null
          repair_status: string | null
          request_count: number
          returned_count: number
          status: string
          updated_at: string
          user_id: string
          window_start: number
        }
        ComputedFields: never
        Insert: {
          bulk_job_id: string
          created_at?: string
          error?: string | null
          id?: string
          mistral_batch_id?: string | null
          mistral_file_id?: string | null
          model?: string | null
          repair_batch_id?: string | null
          repair_file_id?: string | null
          repair_status?: string | null
          request_count?: number
          returned_count?: number
          status?: string
          updated_at?: string
          user_id: string
          window_start?: number
        }
        Update: {
          bulk_job_id?: string
          created_at?: string
          error?: string | null
          id?: string
          mistral_batch_id?: string | null
          mistral_file_id?: string | null
          model?: string | null
          repair_batch_id?: string | null
          repair_file_id?: string | null
          repair_status?: string | null
          request_count?: number
          returned_count?: number
          status?: string
          updated_at?: string
          user_id?: string
          window_start?: number
        }
        Relationships: [
          {
            foreignKeyName: "mistral_batch_jobs_bulk_job_id_fkey"
            columns: ["bulk_job_id"]
            isOneToOne: false
            referencedRelation: "bulk_generation_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      mistral_batch_topics: {
        Row: {
          batch_job_id: string
          bulk_job_id: string
          carry_count: number
          created_at: string
          error: string | null
          id: string
          prepare_searlo_calls: number
          prepared: Json | null
          prompts: NonNullable<Json>
          repair_kind: string | null
          results: NonNullable<Json>
          status: string
          topic_index: number
          topic_keywords: string[]
          topic_name: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          batch_job_id: string
          bulk_job_id: string
          carry_count?: number
          created_at?: string
          error?: string | null
          id?: string
          prepare_searlo_calls?: number
          prepared?: Json | null
          prompts?: NonNullable<Json>
          repair_kind?: string | null
          results?: NonNullable<Json>
          status?: string
          topic_index?: number
          topic_keywords?: string[]
          topic_name: string
          updated_at?: string
        }
        Update: {
          batch_job_id?: string
          bulk_job_id?: string
          carry_count?: number
          created_at?: string
          error?: string | null
          id?: string
          prepare_searlo_calls?: number
          prepared?: Json | null
          prompts?: NonNullable<Json>
          repair_kind?: string | null
          results?: NonNullable<Json>
          status?: string
          topic_index?: number
          topic_keywords?: string[]
          topic_name?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "mistral_batch_topics_batch_job_id_fkey"
            columns: ["batch_job_id"]
            isOneToOne: false
            referencedRelation: "mistral_batch_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "mistral_batch_topics_bulk_job_id_fkey"
            columns: ["bulk_job_id"]
            isOneToOne: false
            referencedRelation: "bulk_generation_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      name_audit_aliases: {
        Row: {
          canonical_key: string
          canonical_name: string
          created_at: string
          job_id: string
          person_key: string
        }
        ComputedFields: never
        Insert: {
          canonical_key: string
          canonical_name: string
          created_at?: string
          job_id: string
          person_key: string
        }
        Update: {
          canonical_key?: string
          canonical_name?: string
          created_at?: string
          job_id?: string
          person_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "name_audit_aliases_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "name_audit_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      name_audit_findings: {
        Row: {
          confidence: string
          created_at: string
          evidence: string | null
          finding_type: string
          group_key: string
          group_members: NonNullable<Json>
          id: string
          job_id: string
          post_url: string | null
          site_id: string
          slug: string
          suggested_name: string | null
          title: string | null
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          confidence?: string
          created_at?: string
          evidence?: string | null
          finding_type: string
          group_key: string
          group_members?: NonNullable<Json>
          id?: string
          job_id: string
          post_url?: string | null
          site_id: string
          slug: string
          suggested_name?: string | null
          title?: string | null
          wp_post_id?: number | null
        }
        Update: {
          confidence?: string
          created_at?: string
          evidence?: string | null
          finding_type?: string
          group_key?: string
          group_members?: NonNullable<Json>
          id?: string
          job_id?: string
          post_url?: string | null
          site_id?: string
          slug?: string
          suggested_name?: string | null
          title?: string | null
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "name_audit_findings_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "name_audit_jobs"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "name_audit_findings_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      name_audit_jobs: {
        Row: {
          created_at: string
          distinct_names: number
          error: string | null
          findings_count: number
          groups: NonNullable<Json>
          groups_found: number
          heartbeat_at: string | null
          id: string
          lease_expires_at: string | null
          processed_names: number
          searches_used: number
          site_id: string
          stage: string
          status: string
          total_slugs: number
          updated_at: string
          user_id: string
          worker_token: string | null
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          distinct_names?: number
          error?: string | null
          findings_count?: number
          groups?: NonNullable<Json>
          groups_found?: number
          heartbeat_at?: string | null
          id?: string
          lease_expires_at?: string | null
          processed_names?: number
          searches_used?: number
          site_id: string
          stage?: string
          status?: string
          total_slugs?: number
          updated_at?: string
          user_id: string
          worker_token?: string | null
        }
        Update: {
          created_at?: string
          distinct_names?: number
          error?: string | null
          findings_count?: number
          groups?: NonNullable<Json>
          groups_found?: number
          heartbeat_at?: string | null
          id?: string
          lease_expires_at?: string | null
          processed_names?: number
          searches_used?: number
          site_id?: string
          stage?: string
          status?: string
          total_slugs?: number
          updated_at?: string
          user_id?: string
          worker_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "name_audit_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      name_audit_key_pool: {
        Row: {
          job_id: string
          n: number
          person_key: string
          toks: string[]
        }
        ComputedFields: never
        Insert: {
          job_id: string
          n: number
          person_key: string
          toks: string[]
        }
        Update: {
          job_id?: string
          n?: number
          person_key?: string
          toks?: string[]
        }
        Relationships: [
          {
            foreignKeyName: "name_audit_key_pool_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "name_audit_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      name_audit_names: {
        Row: {
          claimed_at: string | null
          claimed_by: string | null
          done_at: string | null
          idx: number
          job_id: string
          members: NonNullable<Json>
          person_key: string
        }
        ComputedFields: never
        Insert: {
          claimed_at?: string | null
          claimed_by?: string | null
          done_at?: string | null
          idx: number
          job_id: string
          members?: NonNullable<Json>
          person_key: string
        }
        Update: {
          claimed_at?: string | null
          claimed_by?: string | null
          done_at?: string | null
          idx?: number
          job_id?: string
          members?: NonNullable<Json>
          person_key?: string
        }
        Relationships: [
          {
            foreignKeyName: "name_audit_names_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "name_audit_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      name_audit_slug_keys: {
        Row: {
          canonical_key: string | null
          canonical_name: string | null
          job_id: string
          person_key: string
          slug: string
          status: string | null
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          canonical_key?: string | null
          canonical_name?: string | null
          job_id: string
          person_key: string
          slug: string
          status?: string | null
          wp_post_id?: number | null
        }
        Update: {
          canonical_key?: string | null
          canonical_name?: string | null
          job_id?: string
          person_key?: string
          slug?: string
          status?: string | null
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "name_audit_slug_keys_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "name_audit_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      post_merge_actions: {
        Row: {
          action: string
          applied_at: string | null
          created_at: string
          error: string | null
          group_index: number
          group_key: string
          http_status: number | null
          id: string
          job_id: string
          post_status: string | null
          post_url: string | null
          role: string
          slug: string
          title: string | null
          views: number
          visitors: number
          winner_slug: string | null
          winner_url: string | null
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          action?: string
          applied_at?: string | null
          created_at?: string
          error?: string | null
          group_index?: number
          group_key: string
          http_status?: number | null
          id?: string
          job_id: string
          post_status?: string | null
          post_url?: string | null
          role?: string
          slug: string
          title?: string | null
          views?: number
          visitors?: number
          winner_slug?: string | null
          winner_url?: string | null
          wp_post_id?: number | null
        }
        Update: {
          action?: string
          applied_at?: string | null
          created_at?: string
          error?: string | null
          group_index?: number
          group_key?: string
          http_status?: number | null
          id?: string
          job_id?: string
          post_status?: string | null
          post_url?: string | null
          role?: string
          slug?: string
          title?: string | null
          views?: number
          visitors?: number
          winner_slug?: string | null
          winner_url?: string | null
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "post_merge_actions_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "post_merge_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      post_merge_jobs: {
        Row: {
          audit_job_id: string | null
          batch_size: number
          batches_done: number
          created_at: string
          error: string | null
          failed_count: number
          heartbeat_at: string | null
          id: string
          lease_expires_at: string | null
          mode: string
          processed_posts: number
          redirected_count: number
          site_id: string
          stage: string
          status: string
          total_groups: number
          total_posts: number
          updated_at: string
          worker_token: string | null
        }
        ComputedFields: never
        Insert: {
          audit_job_id?: string | null
          batch_size?: number
          batches_done?: number
          created_at?: string
          error?: string | null
          failed_count?: number
          heartbeat_at?: string | null
          id?: string
          lease_expires_at?: string | null
          mode?: string
          processed_posts?: number
          redirected_count?: number
          site_id: string
          stage?: string
          status?: string
          total_groups?: number
          total_posts?: number
          updated_at?: string
          worker_token?: string | null
        }
        Update: {
          audit_job_id?: string | null
          batch_size?: number
          batches_done?: number
          created_at?: string
          error?: string | null
          failed_count?: number
          heartbeat_at?: string | null
          id?: string
          lease_expires_at?: string | null
          mode?: string
          processed_posts?: number
          redirected_count?: number
          site_id?: string
          stage?: string
          status?: string
          total_groups?: number
          total_posts?: number
          updated_at?: string
          worker_token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "post_merge_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      post_traffic_stats: {
        Row: {
          fetched_at: string
          ga_views: number
          ia_views: number
          ia_visitors: number
          id: string
          site_id: string
          slug: string
          window_days: number
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          fetched_at?: string
          ga_views?: number
          ia_views?: number
          ia_visitors?: number
          id?: string
          site_id: string
          slug: string
          window_days?: number
          wp_post_id?: number | null
        }
        Update: {
          fetched_at?: string
          ga_views?: number
          ia_views?: number
          ia_visitors?: number
          id?: string
          site_id?: string
          slug?: string
          window_days?: number
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "post_traffic_stats_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      post_traffic_sync_jobs: {
        Row: {
          created_at: string
          end_date: string | null
          error: string | null
          ga_available: boolean | null
          ga_note: string | null
          ga_offset: number
          ga_rows: number
          heartbeat_at: string | null
          ia_available: boolean | null
          ia_note: string | null
          ia_page: number
          ia_rows: number
          id: string
          site_id: string
          stage: string
          start_date: string | null
          status: string
          updated_at: string
          window_days: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          end_date?: string | null
          error?: string | null
          ga_available?: boolean | null
          ga_note?: string | null
          ga_offset?: number
          ga_rows?: number
          heartbeat_at?: string | null
          ia_available?: boolean | null
          ia_note?: string | null
          ia_page?: number
          ia_rows?: number
          id?: string
          site_id: string
          stage?: string
          start_date?: string | null
          status?: string
          updated_at?: string
          window_days?: number
        }
        Update: {
          created_at?: string
          end_date?: string | null
          error?: string | null
          ga_available?: boolean | null
          ga_note?: string | null
          ga_offset?: number
          ga_rows?: number
          heartbeat_at?: string | null
          ia_available?: boolean | null
          ia_note?: string | null
          ia_page?: number
          ia_rows?: number
          id?: string
          site_id?: string
          stage?: string
          start_date?: string | null
          status?: string
          updated_at?: string
          window_days?: number
        }
        Relationships: [
          {
            foreignKeyName: "post_traffic_sync_jobs_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      posts: {
        Row: {
          ai_model: string
          ai_provider: string
          bio_diag: Json | null
          cached_prompt_tokens: number
          categories: string[] | null
          completion_tokens: number | null
          content: string | null
          created_at: string
          error: string | null
          excerpt: string | null
          featured_image_url: string | null
          id: string
          image_diag: Json | null
          keywords: string[] | null
          prompt_tokens: number | null
          published_at: string | null
          scheduled_time: string | null
          searlo_calls: number
          site_id: string | null
          status: string
          template_id: string | null
          title: string
          token_usage: Json | null
          updated_at: string
          user_id: string
          wordpress_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          ai_model: string
          ai_provider: string
          bio_diag?: Json | null
          cached_prompt_tokens?: number
          categories?: string[] | null
          completion_tokens?: number | null
          content?: string | null
          created_at?: string
          error?: string | null
          excerpt?: string | null
          featured_image_url?: string | null
          id?: string
          image_diag?: Json | null
          keywords?: string[] | null
          prompt_tokens?: number | null
          published_at?: string | null
          scheduled_time?: string | null
          searlo_calls?: number
          site_id?: string | null
          status?: string
          template_id?: string | null
          title: string
          token_usage?: Json | null
          updated_at?: string
          user_id: string
          wordpress_post_id?: number | null
        }
        Update: {
          ai_model?: string
          ai_provider?: string
          bio_diag?: Json | null
          cached_prompt_tokens?: number
          categories?: string[] | null
          completion_tokens?: number | null
          content?: string | null
          created_at?: string
          error?: string | null
          excerpt?: string | null
          featured_image_url?: string | null
          id?: string
          image_diag?: Json | null
          keywords?: string[] | null
          prompt_tokens?: number | null
          published_at?: string | null
          scheduled_time?: string | null
          searlo_calls?: number
          site_id?: string | null
          status?: string
          template_id?: string | null
          title?: string
          token_usage?: Json | null
          updated_at?: string
          user_id?: string
          wordpress_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "posts_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "posts_template_id_fkey"
            columns: ["template_id"]
            isOneToOne: false
            referencedRelation: "content_templates"
            referencedColumns: ["id"]
          },
        ]
      }
      processed_rss_items: {
        Row: {
          id: string
          item_guid: string
          item_url: string | null
          processed_at: string
          source_name: string | null
          template_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          id?: string
          item_guid: string
          item_url?: string | null
          processed_at?: string
          source_name?: string | null
          template_id?: string | null
          user_id: string
        }
        Update: {
          id?: string
          item_guid?: string
          item_url?: string | null
          processed_at?: string
          source_name?: string | null
          template_id?: string | null
          user_id?: string
        }
        Relationships: []
      }
      rewrite_items: {
        Row: {
          attempts: number
          check_result: Json | null
          cost_usd: number | null
          error: string | null
          id: string
          internal_links: NonNullable<Json>
          job_id: string
          orig_content: string | null
          orig_featured_media: number | null
          orig_link: string | null
          orig_title: string | null
          position: number
          slug: string
          status: string
          updated_at: string
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          check_result?: Json | null
          cost_usd?: number | null
          error?: string | null
          id?: string
          internal_links?: NonNullable<Json>
          job_id: string
          orig_content?: string | null
          orig_featured_media?: number | null
          orig_link?: string | null
          orig_title?: string | null
          position: number
          slug: string
          status?: string
          updated_at?: string
          wp_post_id?: number | null
        }
        Update: {
          attempts?: number
          check_result?: Json | null
          cost_usd?: number | null
          error?: string | null
          id?: string
          internal_links?: NonNullable<Json>
          job_id?: string
          orig_content?: string | null
          orig_featured_media?: number | null
          orig_link?: string | null
          orig_title?: string | null
          position?: number
          slug?: string
          status?: string
          updated_at?: string
          wp_post_id?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "rewrite_items_job_id_fkey"
            columns: ["job_id"]
            isOneToOne: false
            referencedRelation: "rewrite_jobs"
            referencedColumns: ["id"]
          },
        ]
      }
      rewrite_jobs: {
        Row: {
          ai_model: string
          created_at: string
          done_count: number
          id: string
          last_error: string | null
          lease_until: string | null
          reuse_products: boolean
          site_id: string
          status: string
          stop_after: number
          template_id: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          ai_model?: string
          created_at?: string
          done_count?: number
          id?: string
          last_error?: string | null
          lease_until?: string | null
          reuse_products?: boolean
          site_id: string
          status?: string
          stop_after?: number
          template_id: string
          updated_at?: string
        }
        Update: {
          ai_model?: string
          created_at?: string
          done_count?: number
          id?: string
          last_error?: string | null
          lease_until?: string | null
          reuse_products?: boolean
          site_id?: string
          status?: string
          stop_after?: number
          template_id?: string
          updated_at?: string
        }
        Relationships: []
      }
      topic_quality_reviews: {
        Row: {
          ai_unchecked: number
          created_at: string
          fixed_count: number
          id: string
          kept_count: number
          mode: string
          rejected_count: number
          rows: NonNullable<Json>
          site_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          ai_unchecked?: number
          created_at?: string
          fixed_count?: number
          id?: string
          kept_count?: number
          mode?: string
          rejected_count?: number
          rows?: NonNullable<Json>
          site_id: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Update: {
          ai_unchecked?: number
          created_at?: string
          fixed_count?: number
          id?: string
          kept_count?: number
          mode?: string
          rejected_count?: number
          rows?: NonNullable<Json>
          site_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topic_quality_reviews_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      topic_url_changes: {
        Row: {
          created_at: string
          error: string | null
          id: string
          kind: string
          new_slug: string
          new_url: string
          old_slug: string
          old_url: string
          original_snapshot: Json | null
          redirect_verified: boolean
          site_id: string
          source: string
          status: string
          topic_name: string
          updated_at: string
          wp_post_id: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          new_slug: string
          new_url: string
          old_slug: string
          old_url: string
          original_snapshot?: Json | null
          redirect_verified?: boolean
          site_id: string
          source: string
          status?: string
          topic_name: string
          updated_at?: string
          wp_post_id: number
        }
        Update: {
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          new_slug?: string
          new_url?: string
          old_slug?: string
          old_url?: string
          original_snapshot?: Json | null
          redirect_verified?: boolean
          site_id?: string
          source?: string
          status?: string
          topic_name?: string
          updated_at?: string
          wp_post_id?: number
        }
        Relationships: [
          {
            foreignKeyName: "topic_url_changes_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      topics: {
        Row: {
          created_at: string
          id: string
          is_skip: boolean
          keywords: string[] | null
          name: string
          posts_count: number | null
          site_id: string | null
          sort_order: number | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          is_skip?: boolean
          keywords?: string[] | null
          name: string
          posts_count?: number | null
          site_id?: string | null
          sort_order?: number | null
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          is_skip?: boolean
          keywords?: string[] | null
          name?: string
          posts_count?: number | null
          site_id?: string | null
          sort_order?: number | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "topics_site_id_fkey"
            columns: ["site_id"]
            isOneToOne: false
            referencedRelation: "wordpress_sites"
            referencedColumns: ["id"]
          },
        ]
      }
      wordpress_sites: {
        Row: {
          amazon_affiliate_tag: string | null
          application_password: string
          created_at: string
          id: string
          is_connected: boolean | null
          name: string
          niche: string | null
          niche_notes: string | null
          site_url: string
          updated_at: string
          user_id: string
          username: string
        }
        ComputedFields: never
        Insert: {
          amazon_affiliate_tag?: string | null
          application_password: string
          created_at?: string
          id?: string
          is_connected?: boolean | null
          name: string
          niche?: string | null
          niche_notes?: string | null
          site_url: string
          updated_at?: string
          user_id: string
          username: string
        }
        Update: {
          amazon_affiliate_tag?: string | null
          application_password?: string
          created_at?: string
          id?: string
          is_connected?: boolean | null
          name?: string
          niche?: string | null
          niche_notes?: string | null
          site_url?: string
          updated_at?: string
          user_id?: string
          username?: string
        }
        Relationships: []
      }
      wp_slug_cache: {
        Row: {
          id: string
          site_id: string
          slug: string
          status: string | null
          synced_at: string
          wp_post_id: number | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          site_id: string
          slug: string
          status?: string | null
          synced_at?: string
          wp_post_id?: number | null
        }
        Update: {
          id?: string
          site_id?: string
          slug?: string
          status?: string | null
          synced_at?: string
          wp_post_id?: number | null
        }
        Relationships: []
      }
      wp_slug_sync_jobs: {
        Row: {
          created_at: string
          current_page: number
          error: string | null
          id: string
          per_page: number
          site_id: string
          status: string
          total_estimated: number
          total_synced: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          current_page?: number
          error?: string | null
          id?: string
          per_page?: number
          site_id: string
          status?: string
          total_estimated?: number
          total_synced?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          current_page?: number
          error?: string | null
          id?: string
          per_page?: number
          site_id?: string
          status?: string
          total_estimated?: number
          total_synced?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      claim_bulk_generation_job: {
        Args: {
          p_job_id: string
          p_lease_seconds?: number
          p_worker_token: string
        }
        Returns: {
          ai_calls_count: number
          ai_model: string | null
          ai_provider: string | null
          auto_publish: boolean
          batch_phase: string | null
          completed_posts: NonNullable<Json>
          completion_tokens: number
          created_at: string
          current_activity: string | null
          current_index: number
          error: string | null
          facts_model: string | null
          failed_posts: NonNullable<Json>
          heartbeat_at: string | null
          id: string
          lease_expires_at: string | null
          prioritize_creator: boolean
          prompt_tokens: number
          publish_private: boolean
          recipe_card_model: string | null
          recovery_count: number
          schedule_first_immediate: boolean | null
          schedule_interval_hours: number | null
          schedule_interval_minutes: number
          schedule_start_at: string | null
          site_id: string | null
          skip_duplicate_check: boolean
          status: string
          style_color: string | null
          style_font: string | null
          template_id: string
          topics: NonNullable<Json>
          total_count: number
          total_tokens: number
          transient_retries: number
          updated_at: string
          use_batch: boolean
          use_research: boolean
          user_id: string
          worker_attempt: number
          worker_token: string | null
        }[]
        SetofOptions: {
          from: "*"
          to: "bulk_generation_jobs"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      content_audit_bump: {
        Args: {
          p_findings: number
          p_job_id: string
          p_processed: number
          p_searches: number
        }
        Returns: undefined
      }
      content_audit_claim_batch: {
        Args: {
          p_job_id: string
          p_limit: number
          p_stale_seconds?: number
          p_worker: string
        }
        Returns: {
          idx: number
          slug: string
          status: string
          wp_post_id: number
        }[]
      }
      content_audit_mark_done: {
        Args: { p_idxs: number[]; p_job_id: string }
        Returns: number
      }
      content_audit_progress: {
        Args: { p_job_id: string }
        Returns: {
          done: number
          remaining: number
        }[]
      }
      content_audit_stage_chunk: {
        Args: {
          p_after_slug: string
          p_job_id: string
          p_limit?: number
          p_site_id: string
          p_start_idx: number
        }
        Returns: Json
      }
      delete_all_topics_for_site: {
        Args: { p_site_id: string }
        Returns: number
      }
      delete_topics_matching_slug_cache: {
        Args: { p_site_id: string }
        Returns: number
      }
      get_remaining_topic_counts: {
        Args: Record<PropertyKey, never>
        Returns: {
          remaining: number
          site_id: string
          total: number
        }[]
      }
      increment_bulk_job_tokens: {
        Args: {
          p_calls: number
          p_completion_tokens: number
          p_job_id: string
          p_prompt_tokens: number
        }
        Returns: undefined
      }
      name_audit_build_pool: {
        Args: { p_after_key: string; p_job_id: string; p_limit?: number }
        Returns: Json
      }
      name_audit_bump: {
        Args: {
          p_findings: number
          p_job_id: string
          p_processed: number
          p_searches: number
        }
        Returns: undefined
      }
      name_audit_canonical_collapse: {
        Args: { p_job_id: string }
        Returns: number
      }
      name_audit_canonicalize_chunk: {
        Args: { p_after_key: string; p_job_id: string; p_limit?: number }
        Returns: Json
      }
      name_audit_canonicalize_keys: {
        Args: { p_job_id: string; p_keys: string[] }
        Returns: number
      }
      name_audit_claim_batch: {
        Args: {
          p_job_id: string
          p_limit: number
          p_stale_seconds?: number
          p_worker: string
        }
        Returns: {
          idx: number
          members: Json
          person_key: string
        }[]
      }
      name_audit_dupes_chunk: {
        Args: {
          p_after_key: string
          p_job_id: string
          p_limit?: number
          p_site_id: string
        }
        Returns: Json
      }
      name_audit_fuzzy_merge: {
        Args: { p_after_key: string; p_job_id: string; p_limit?: number }
        Returns: Json
      }
      name_audit_group_chunk: {
        Args: {
          p_after_slug: string
          p_job_id: string
          p_limit?: number
          p_site_id: string
        }
        Returns: Json
      }
      name_audit_is_duo: {
        Args: { p_job_id: string; p_toks: string[] }
        Returns: boolean
      }
      name_audit_is_edit1: { Args: { a: string; b: string }; Returns: boolean }
      name_audit_is_subseq: {
        Args: { p_long: string[]; p_short: string[] }
        Returns: boolean
      }
      name_audit_lookalike_candidates: {
        Args: { p_after?: string; p_job_id: string; p_limit?: number }
        Returns: {
          alternatives: string[]
          person_key: string
          toks: string[]
        }[]
      }
      name_audit_mark_couples: {
        Args: {
          p_after_slug?: string
          p_job_id: string
          p_limit?: number
          p_site_id: string
          p_site_url: string
        }
        Returns: Json
      }
      name_audit_mark_done: {
        Args: { p_idxs: number[]; p_job_id: string }
        Returns: number
      }
      name_audit_names_chunk: {
        Args: {
          p_after_key: string
          p_job_id: string
          p_limit?: number
          p_start_idx: number
        }
        Returns: Json
      }
      name_audit_progress: {
        Args: { p_job_id: string }
        Returns: {
          done: number
          remaining: number
        }[]
      }
      name_audit_single_token_keys: {
        Args: { p_after_key: string; p_job_id: string; p_limit?: number }
        Returns: {
          person_key: string
        }[]
      }
      name_audit_unmerged_count: { Args: { p_job_id: string }; Returns: number }
      name_audit_unmerged_keys: {
        Args: { p_job_id: string; p_limit?: number }
        Returns: {
          person_key: string
        }[]
      }
      name_audit_unmerged_keys_after: {
        Args: { p_after_key?: string; p_job_id: string; p_scan?: number }
        Returns: Json
      }
      post_merge_stage_revert: { Args: { p_site_id: string }; Returns: string }
      recover_expired_bulk_generation_jobs: {
        Args: Record<PropertyKey, never>
        Returns: {
          job_id: string
        }[]
      }
      topic_slugify: { Args: { p_name: string }; Returns: string }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {},
  },
} as const
