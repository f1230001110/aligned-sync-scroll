// 簡單的插件功能測試腳本
// 這個腳本用於驗證插件的基本結構和邏輯

const fs = require('fs');
const path = require('path');

console.log('🔍 開始測試 Obsidian Sync Scroll 插件...\n');

// 測試 1: 檢查必要文件是否存在
console.log('📁 檢查必要文件...');
const requiredFiles = [
    'manifest.json',
    'main.js',
    'main.ts',
    'package.json'
];

let allFilesExist = true;
requiredFiles.forEach(file => {
    if (fs.existsSync(file)) {
        console.log(`✅ ${file} 存在`);
    } else {
        console.log(`❌ ${file} 不存在`);
        allFilesExist = false;
    }
});

if (!allFilesExist) {
    console.log('\n❌ 測試失敗：缺少必要文件');
    process.exit(1);
}

// 測試 2: 檢查 manifest.json 格式
console.log('\n📋 檢查 manifest.json...');
try {
    const manifest = JSON.parse(fs.readFileSync('manifest.json', 'utf8'));
    const requiredFields = ['id', 'name', 'version', 'minAppVersion', 'description'];
    
    let manifestValid = true;
    requiredFields.forEach(field => {
        if (manifest[field]) {
            console.log(`✅ ${field}: ${manifest[field]}`);
        } else {
            console.log(`❌ 缺少必要字段: ${field}`);
            manifestValid = false;
        }
    });
    
    if (!manifestValid) {
        console.log('\n❌ manifest.json 格式不正確');
        process.exit(1);
    }
} catch (error) {
    console.log(`❌ manifest.json 解析錯誤: ${error.message}`);
    process.exit(1);
}

// 測試 3: 檢查編譯後的 main.js
console.log('\n🔧 檢查編譯結果...');
try {
    const mainJs = fs.readFileSync('main.js', 'utf8');
    
    // 檢查是否包含關鍵功能
    const keyFeatures = [
        'SyncScrollPlugin',
        'toggleSyncScroll',
        'setupSyncScroll',
        'syncScroll',
        'setStartLine'
    ];
    
    let featuresFound = true;
    keyFeatures.forEach(feature => {
        if (mainJs.includes(feature)) {
            console.log(`✅ 包含功能: ${feature}`);
        } else {
            console.log(`❌ 缺少功能: ${feature}`);
            featuresFound = false;
        }
    });
    
    if (!featuresFound) {
        console.log('\n❌ 編譯結果缺少關鍵功能');
        process.exit(1);
    }
} catch (error) {
    console.log(`❌ 讀取 main.js 錯誤: ${error.message}`);
    process.exit(1);
}

// 測試 4: 檢查 TypeScript 源碼結構
console.log('\n📝 檢查 TypeScript 源碼...');
try {
    const mainTs = fs.readFileSync('main.ts', 'utf8');
    
    // 檢查類和接口定義
    const codeStructures = [
        'interface SyncScrollSettings',
        'class SyncScrollPlugin extends Plugin',
        'class SyncScrollSettingTab extends PluginSettingTab',
        'async onload()',
        'onunload()',
        'toggleSyncScroll()',
        'setupSyncScroll()',
        'syncScroll('
    ];
    
    let structuresFound = true;
    codeStructures.forEach(structure => {
        if (mainTs.includes(structure)) {
            console.log(`✅ 包含結構: ${structure}`);
        } else {
            console.log(`❌ 缺少結構: ${structure}`);
            structuresFound = false;
        }
    });
    
    if (!structuresFound) {
        console.log('\n❌ TypeScript 源碼結構不完整');
        process.exit(1);
    }
} catch (error) {
    console.log(`❌ 讀取 main.ts 錯誤: ${error.message}`);
    process.exit(1);
}

// 測試 5: 檢查文件大小
console.log('\n📏 檢查文件大小...');
const stats = fs.statSync('main.js');
const fileSizeKB = Math.round(stats.size / 1024);
console.log(`✅ main.js 大小: ${fileSizeKB} KB`);

if (fileSizeKB < 1) {
    console.log('⚠️  警告: 編譯後文件過小，可能編譯不完整');
} else if (fileSizeKB > 100) {
    console.log('⚠️  警告: 編譯後文件較大，可能包含不必要的依賴');
} else {
    console.log('✅ 文件大小合理');
}

console.log('\n🎉 所有測試通過！插件基本結構正確。');
console.log('\n📋 測試總結:');
console.log('✅ 必要文件完整');
console.log('✅ manifest.json 格式正確');
console.log('✅ 編譯結果包含所有功能');
console.log('✅ TypeScript 源碼結構完整');
console.log('✅ 文件大小合理');

console.log('\n🔧 下一步建議:');
console.log('1. 將插件文件複製到 Obsidian 的插件目錄');
console.log('2. 在 Obsidian 中啟用插件');
console.log('3. 測試同步滾動功能');
console.log('4. 測試起始行設定功能');
console.log('5. 檢查狀態欄顯示');

