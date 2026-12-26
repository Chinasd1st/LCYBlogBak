<script setup>
import { ref, onMounted } from 'vue'
import Timeline from './Timeline.vue'

const posts = ref([])
const loaded = ref(false)

onMounted(async () => {
  try {
    const res = await fetch('/LCYBlogBak/timeline.json')
    if (res.ok) posts.value = await res.json()
  } catch (e) {
    console.error('Failed to load timeline:', e)
  } finally {
    loaded.value = true
  }
})
</script>

<template>
  <div class="home-timeline">
    <Timeline v-if="loaded" :posts="posts" :limit="10" :show-more="true" />
  </div>
</template>

<style>
.home-timeline {
  max-width: 1152px;
  margin: 3rem auto 0;
  padding: 0 24px;
}
</style>
