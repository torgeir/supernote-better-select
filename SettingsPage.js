import React, { useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { PluginManager } from 'sn-plugin-lib';
import { settings, onSettingsChange, setLeftHanded } from './settings';

const HANDS = [
  { leftHanded: false, name: 'Right-handed', image: require('./assets/right-handed.png') },
  { leftHanded: true, name: 'Left-handed', image: require('./assets/left-handed.png') },
];

// Opens from Settings, Apps, Plugins on the device.
export default function Settings() {
  const [chosen, setChosen] = useState(settings.leftHanded);
  const [saved, setSaved] = useState(true);

  useEffect(() => {
    const sync = () => setChosen(settings.leftHanded);
    const stop = onSettingsChange(sync);
    sync();
    return stop;
  }, []);

  return (
    <View style={styles.page}>
      <Text style={styles.heading}>Better Select</Text>
      <Text style={styles.text}>Which way do you draw the select and erase signs?</Text>
      {HANDS.map(({ leftHanded, name, image }) => {
        const on = chosen === leftHanded;
        return (
          <Pressable
            key={name}
            style={[styles.choice, on && styles.chosen]}
            onPress={async () => setSaved(await setLeftHanded(leftHanded))}>
            <Text style={styles.name}>{`${on ? '●' : '○'}  ${name}`}</Text>
            <Image source={image} style={styles.image} resizeMode="contain" />
          </Pressable>
        );
      })}
      {saved ? null : (
        <Text style={styles.text}>Could not save this. It lasts until the device restarts.</Text>
      )}
      <Pressable style={styles.done} onPress={() => PluginManager.closePluginView().catch(() => {})}>
        <Text style={styles.doneText}>Done</Text>
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: '#fff', padding: 40 },
  heading: { fontSize: 32, fontWeight: '700', color: '#000', marginBottom: 12 },
  text: { fontSize: 20, color: '#000', marginBottom: 20 },
  choice: { borderWidth: 1, borderColor: '#888', borderRadius: 8, padding: 20, marginBottom: 20 },
  chosen: { borderWidth: 4, borderColor: '#000', padding: 17 },
  name: { fontSize: 24, color: '#000', marginBottom: 12 },
  image: { width: '100%', height: 150 },
  done: { alignSelf: 'flex-end', backgroundColor: '#000', borderRadius: 8, paddingVertical: 14, paddingHorizontal: 36 },
  doneText: { fontSize: 22, color: '#fff' },
});
