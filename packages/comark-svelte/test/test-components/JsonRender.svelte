<script lang="ts">
  let { spec }: { spec?: unknown } = $props()
</script>

<div class="json-render">{typeof spec}:{JSON.stringify(spec)}</div>
