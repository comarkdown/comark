<script lang="ts">
  let { spec, loading = false }: { spec?: unknown; loading?: boolean } = $props()
</script>

<div class="json-render" data-loading={loading}>{typeof spec}:{JSON.stringify(spec)}</div>
