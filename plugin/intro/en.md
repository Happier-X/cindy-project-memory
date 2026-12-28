v4.4 syncs approved notes directly into Cindy native project memory through a background worker, without plugin selection or relying on AI tool calls. It binds native filenames for in-place updates and adds daily caps and backoff to automatic history mining.

v4.3 merges .cindy-worktrees sessions into their base project, fixes paths being misclassified as secrets, and enables throttled automatic history mining via Cindy lightweight model with a local rule fallback. You can turn off auto mining in settings or run it per project in Memory Center.

v4.2 enables hands-free sync by default: explicit user rules and verified fixes take effect automatically, and newer rules on the same topic supersede older ones. A bundled skill and startup tools sync approved notes into Cindy native memory across local tasks without selecting the plugin or clicking approve. You can turn off auto-approval in settings and review synced or superseded items in Memory Center.

Open Memory Center in navigation or More to search across projects, view counts and edit notes. Memory insights show scanned messages, extracted candidates, filter reasons and recall hits by project, with buttons to backfill the last 30 or 90 days in batches. Insights store counters only, not chat text. Backup and restore uses Library staging for JSON and Markdown exports. Protect plaintext paths and notes. Restore by original path as drafts, skipping duplicates and retaining expiry and archives. Native memories are excluded.

Review conflicts, expiry and archives by project. Adjust importance and lifetime per note. Timed notes skip native sync. Conflicting and expired notes are withheld from recall. Restore archived notes as drafts.

Online hybrid recall is off by default. Enabling it per folder sends short queries (possibly the entire message), up to 24 approved summaries and up to 5 candidates in full to SiliconFlow. Reference-only notes participate but stay out of the native sync queue. Keep this off for private projects.

In Review earlier conversations, open Extract lessons from selected messages to preview locally. Only when you submit, up to six checked excerpts are sent to the Cindy model, which may use cloud services and quota. Verify the resulting drafts. Unrelated turns no longer include the most recent note by default.

Installation enables local message and turn events even for tasks that have not selected this plugin. The plugin extracts rules from user messages and incrementally checks user and AI text after completed turns. Drafts and progress stay in private plugin files, separate from native memory. Pause in plugin details.

Start with Review earlier conversations. Choose a folder and 7, 30 or 90 days. Extract drafts, verify the source and approve useful notes. A repeat scan resumes previous progress.

Select Project Memory for context and instructions in a task in the same folder. The task AI can recall approved notes and sync them to enabled Cindy project memory. Manage native notes under Personalization.

Optional AI refinement sends up to 10 drafts from the enabled folder to Cindy's lightweight model, which may use cloud services and quota. Check the originals. Saving a SiliconFlow key enables BGE-M3 for all projects. Ranking sends the query and up to 24 uncached summaries. Clear the key to disable ranking. Clear local vectors separately per folder.
