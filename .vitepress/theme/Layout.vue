<script setup>
import DefaultTheme from 'vitepress/theme'
import Lightbox from './components/Lightbox.vue'
import DeployTime from './components/DeployTime.vue'
import HomeTimeline from './components/HomeTimeline.vue'

const { Layout: DefaultLayout } = DefaultTheme
</script>

<template>
  <DefaultLayout>
    <template #layout-top>
      <Lightbox />
    </template>
    <template #home-features-after>
      <DeployTime />
      <HomeTimeline />
    </template>
  </DefaultLayout>
</template>
