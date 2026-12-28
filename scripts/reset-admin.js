// Restablece el usuario `admin`.
// Uso: node scripts/reset-admin.js [contraseña]
// Sin argumento (ni variable ADMIN_PASSWORD) se genera una contraseña aleatoria y se muestra una sola vez.
const crypto = require('crypto');
const db = require('../src/db');
const bcrypt = require('bcrypt');

(async () => {
    try {
        const provided = process.argv[2] || process.env.ADMIN_PASSWORD;
        if (provided && (provided.length < 8 || provided.length > 72)) {
            console.error('La contraseña debe tener entre 8 y 72 caracteres.');
            process.exit(1);
        }
        const password = provided || crypto.randomBytes(12).toString('base64url');

        await db.initDB();
        console.log('Deleting admin user...');
        await db.deleteUser('admin');

        console.log('Creating new admin user...');
        const hash = await bcrypt.hash(password, 10);
        await db.createUser('admin', hash, 'admin');

        if (provided) {
            console.log('✓ Admin user reset. User: admin (contraseña: la indicada).');
        } else {
            console.log(`✓ Admin user reset. User: admin, Pass: ${password}`);
            console.log('  Guárdala ahora: no se volverá a mostrar.');
        }
    } catch (err) {
        console.error('Error:', err);
        process.exit(1);
    }
})();
